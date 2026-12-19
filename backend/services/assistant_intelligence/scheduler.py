import datetime
import re
from typing import Any
from zoneinfo import ZoneInfo

from django.utils import timezone

from apps.assistant.models import ConsentPreference, Reminder, ReminderDelivery
from apps.notifications.models import Notification
from services.email_service import resend_configured, send_nexus_email
from .analytics import generate_productivity_insights
from .memory import get_or_create_consent
from .planner import user_local_today


def parse_natural_reminder(text: str, user) -> dict[str, Any]:
    """
    Extracts title, target UTC datetime (`remind_at`), local timezone, and recurrence
    from phrases like:
      - "remind me tomorrow at 8 AM about standup"
      - "remind me to drink water every 2 hours"
      - "remind me before my interview"
    """
    raw = ' '.join(str(text or '').split()).strip()
    today_local, tz_name = user_local_today(user)
    tz = ZoneInfo(tz_name)
    now_local = timezone.now().astimezone(tz)

    recurrence = 'none'
    low = raw.lower()
    if re.search(r'\bevery\s+(?:2|two)\s+hours?\b', low):
        recurrence = 'every_2_hours'
    elif re.search(r'\bevery\s+hour\b|\bhourly\b', low):
        recurrence = 'hourly'
    elif re.search(r'\bevery\s+day\b|\bdaily\b', low):
        recurrence = 'daily'
    elif re.search(r'\bevery\s+week\b|\bweekly\b', low):
        recurrence = 'weekly'

    target_date = today_local
    if re.search(r'\btomorrow\b', low):
        target_date = today_local + datetime.timedelta(days=1)
    elif re.search(r'\bnext\s+week\b', low):
        target_date = today_local + datetime.timedelta(days=7)
    else:
        m_iso = re.search(r'\b(20\d{2}-\d{2}-\d{2})\b', low)
        if m_iso:
            try:
                target_date = datetime.date.fromisoformat(m_iso.group(1))
            except ValueError:
                pass
        else:
            weekdays = {'monday': 0, 'tuesday': 1, 'wednesday': 2, 'thursday': 3, 'friday': 4, 'saturday': 5, 'sunday': 6}
            for wname, widx in weekdays.items():
                if re.search(rf'\b{wname}\b', low):
                    delta_d = (widx - today_local.weekday()) % 7
                    if delta_d == 0:
                        delta_d = 7
                    target_date = today_local + datetime.timedelta(days=delta_d)
                    break

    # Relative offset e.g. "in 30 minutes", "every 2 hours"
    m_in = re.search(r'\bin\s+(\d+)\s*(minute|min|mins|minutes|hour|hours|hr|hrs)\b', low)
    if m_in:
        amt = max(1, min(10080, int(m_in.group(1))))
        unit = m_in.group(2)
        delta = datetime.timedelta(hours=amt) if unit.startswith(('h',)) else datetime.timedelta(minutes=amt)
        target_local = now_local + delta
    elif recurrence == 'every_2_hours' and not re.search(r'\bat\s+\d', low):
        target_local = now_local + datetime.timedelta(hours=2)
    elif recurrence == 'hourly' and not re.search(r'\bat\s+\d', low):
        target_local = now_local + datetime.timedelta(hours=1)
    else:
        # Clock time like "at 8 AM", "at 18:30", "8:15 pm"
        m_tm = re.search(r'(?:\bat\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b', low)
        if m_tm:
            hh = int(m_tm.group(1))
            mm = int(m_tm.group(2) or 0)
            ampm = m_tm.group(3)
            if 1 <= hh <= 12 and 0 <= mm <= 59:
                if ampm == 'pm' and hh < 12:
                    hh += 12
                elif ampm == 'am' and hh == 12:
                    hh = 0
                target_local = datetime.datetime.combine(target_date, datetime.time(hh, mm), tzinfo=tz)
            else:
                target_local = now_local + datetime.timedelta(hours=1)
        else:
            m_24 = re.search(r'\bat\s+(\d{1,2}):(\d{2})\b', low)
            if m_24 and 0 <= int(m_24.group(1)) <= 23 and 0 <= int(m_24.group(2)) <= 59:
                hh, mm = int(m_24.group(1)), int(m_24.group(2))
                target_local = datetime.datetime.combine(target_date, datetime.time(hh, mm), tzinfo=tz)
            elif re.search(r'\btonight\b', low):
                target_local = datetime.datetime.combine(target_date, datetime.time(21, 0), tzinfo=tz)
            elif re.search(r'\bthis\s+evening\b', low):
                target_local = datetime.datetime.combine(target_date, datetime.time(18, 0), tzinfo=tz)
            elif re.search(r'\bthis\s+morning\b', low):
                target_local = datetime.datetime.combine(target_date, datetime.time(9, 0), tzinfo=tz)
            else:
                target_local = now_local + datetime.timedelta(hours=1)

    if target_local <= now_local and recurrence == 'none':
        target_local = target_local + datetime.timedelta(days=1)

    # Clean human-readable reminder title
    title = re.sub(
        r'^(?:please\s+)?(?:set\s+a\s+)?remind(?:er)?(?:\s+me)?(?:\s+to|\s+about|\s+for)?\s*',
        '',
        raw,
        flags=re.I,
    )
    title = re.sub(
        r'\b(?:tomorrow|today|every\s+(?:two|2)\s+hours?|every\s+hour|hourly|daily|weekly|every\s+day|every\s+week|in\s+\d+\s*(?:minutes?|mins?|hours?|hrs?)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b',
        ' ',
        title,
        flags=re.I,
    )
    title = ' '.join(title.split()).strip(' ,.-:;') or raw[:120]

    return {
        'title': title[:180],
        'remind_at': target_local.astimezone(datetime.timezone.utc),
        'local_display': target_local.strftime('%Y-%m-%d %I:%M %p %Z'),
        'timezone_name': tz_name,
        'recurrence': recurrence,
    }


def _next_occurrence(rem: Reminder) -> datetime.datetime | None:
    base = rem.remind_at or timezone.now()
    rec = rem.recurrence
    if rec == 'hourly':
        return base + datetime.timedelta(hours=1)
    if rec == 'every_2_hours':
        return base + datetime.timedelta(hours=2)
    if rec == 'daily':
        return base + datetime.timedelta(days=1)
    if rec == 'weekly':
        return base + datetime.timedelta(days=7)
    if rec == 'monthly':
        return base + datetime.timedelta(days=30)
    return None


def dispatch_due_reminders(*, user=None, max_batch: int = 25) -> dict[str, Any]:
    """
    Persistent due-reminder sweep. Invoked either via Supabase Cron/external cron hitting
    `/api/v1/assistant/scheduler/tick/` (works even when users are logged out) OR opportunistically
    by active requests. Uses duplicate prevention & bounded retries.
    """
    now = timezone.now()
    qs = Reminder.objects.filter(
        status__in=('scheduled', 'snoozed'),
        remind_at__lte=now,
    ).select_related('user')
    if user is not None:
        qs = qs.filter(user=user)

    delivered = 0
    emailed = 0
    failed = 0
    for rem in qs.order_by('remind_at')[:max_batch]:
        # Duplicate protection within a 90s trigger window
        recent_dup = ReminderDelivery.objects.filter(
            reminder=rem,
            triggered_at__gte=now - datetime.timedelta(seconds=90),
        ).exists()
        if recent_dup:
            continue

        consent = get_or_create_consent(rem.user)
        channels = rem.channels or ['in_app', 'email']

        if 'in_app' in channels or 'browser' in channels:
            Notification.objects.create(
                user=rem.user,
                title=f"Reminder · {rem.title[:100]}",
                message=rem.message or f"Scheduled reminder ({rem.timezone_name})",
                kind='reminder',
                category='reminder',
                action_url='/app/assistant?tab=reminders',
                reminder_id=rem.id,
            )
            ReminderDelivery.objects.create(
                reminder=rem,
                user=rem.user,
                channel='in_app',
                status='delivered',
                detail='In-app notification created',
            )
            delivered += 1

        if 'email' in channels and consent.email_reminders_enabled and rem.user.email and resend_configured():
            try:
                send_nexus_email(
                    rem.user.email,
                    category='notification',
                    subject=f"NexusAI Reminder: {rem.title[:80]}",
                    heading='Scheduled Reminder',
                    body_lines=[
                        f"Your reminder '{rem.title}' is due now.",
                        rem.message or '',
                    ],
                    user=rem.user,
                )
                ReminderDelivery.objects.create(
                    reminder=rem,
                    user=rem.user,
                    channel='email',
                    status='delivered',
                    detail=f'Sent to {rem.user.email}',
                )
                emailed += 1
            except Exception as exc:
                failed += 1
                rem.retry_count += 1
                ReminderDelivery.objects.create(
                    reminder=rem,
                    user=rem.user,
                    channel='email',
                    status='failed',
                    detail=str(exc)[:200],
                )

        rem.last_triggered_at = now
        nxt = _next_occurrence(rem) if rem.recurrence != 'none' else None
        if nxt:
            while nxt <= now:
                nxt_step = Reminder(remind_at=nxt, recurrence=rem.recurrence)
                nxt = _next_occurrence(nxt_step)
                if not nxt:
                    break
            rem.remind_at = nxt or (now + datetime.timedelta(days=1))
            rem.status = 'scheduled'
            rem.snoozed_until = None
        else:
            rem.status = 'sent' if failed == 0 or 'in_app' in channels else 'failed'
        rem.save()

    return {'checked_at': now.isoformat(), 'delivered_in_app': delivered, 'emailed': emailed, 'failed': failed}


def run_opt_in_periodic_summaries(*, max_users: int = 15) -> dict[str, int]:
    """Generates daily/weekly productivity summaries ONLY for users who explicitly opted in, in their local timezone."""
    daily_count = 0
    weekly_count = 0
    for cp in ConsentPreference.objects.filter(auto_daily_summary=True).select_related('user')[:max_users]:
        user_today, _ = user_local_today(cp.user)
        if not cp.user.productivity_summaries.filter(period_type='daily', period_end=user_today).exists():
            generate_productivity_insights(cp.user, period_type='daily')
            daily_count += 1
    for cp in ConsentPreference.objects.filter(auto_weekly_summary=True).select_related('user')[:max_users]:
        user_today, _ = user_local_today(cp.user)
        if user_today.weekday() == 6 and not cp.user.productivity_summaries.filter(period_type='weekly', period_end=user_today).exists():
            generate_productivity_insights(cp.user, period_type='weekly')
            weekly_count += 1
    return {'daily_generated': daily_count, 'weekly_generated': weekly_count}
