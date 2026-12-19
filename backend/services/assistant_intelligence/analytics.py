import datetime
import os
from typing import Any

from django.db.models import Count, Sum
from django.utils import timezone

from apps.assistant.models import (
    ConversationSummary,
    DailyActivity,
    GoalMilestone,
    HabitLog,
    JournalEntry,
    ProductivitySummary,
    RoutineTask,
    UserGoal,
    UserHabit,
)
from .planner import user_local_today


def recalculate_goal_progress(goal: UserGoal) -> float:
    """Computes genuine progress strictly from recorded milestones, linked tasks, and current_value/target_value."""
    milestones = list(goal.milestones.all())
    tasks = list(goal.tasks.exclude(status='skipped'))
    scores: list[float] = []

    if milestones:
        done_ms = sum(1 for m in milestones if m.is_completed)
        scores.append((done_ms / len(milestones)) * 100.0)
    if tasks:
        done_t = sum(1 for t in tasks if t.status == 'completed')
        scores.append((done_t / len(tasks)) * 100.0)
    if goal.target_value and float(goal.target_value) > 0 and float(goal.current_value) > 0:
        scores.append(min(100.0, (float(goal.current_value) / float(goal.target_value)) * 100.0))

    pct = round(sum(scores) / len(scores), 1) if scores else 0.0
    goal.progress_pct = min(100.0, max(0.0, pct))
    if goal.progress_pct >= 100.0 and goal.status == 'active':
        goal.status = 'completed'
    elif goal.progress_pct < 100.0 and goal.status == 'completed' and scores:
        goal.status = 'active'
    goal.save(update_fields=['progress_pct', 'status', 'updated_at'])
    return goal.progress_pct


def recalculate_habit_streaks(habit: UserHabit, ref_date: datetime.date | None = None):
    done_dates = sorted(
        set(HabitLog.objects.filter(habit=habit, completed=True).values_list('log_date', flat=True))
    )
    if not done_dates:
        habit.current_streak = 0
        habit.last_completed_date = None
        habit.save(update_fields=['current_streak', 'last_completed_date', 'updated_at'])
        return
    best = 1
    run = 1
    for i in range(1, len(done_dates)):
        gap = (done_dates[i] - done_dates[i - 1]).days
        if gap == 1 or (habit.frequency == 'weekly' and gap <= 7):
            run += 1
        else:
            run = 1
        if run > best:
            best = run

    today = ref_date or done_dates[-1]
    cur = 0
    latest = done_dates[-1]
    allowed_gap = 7 if habit.frequency == 'weekly' else 1
    if (today - latest).days <= allowed_gap:
        cur = 1
        for i in range(len(done_dates) - 2, -1, -1):
            gap = (done_dates[i + 1] - done_dates[i]).days
            if gap <= allowed_gap:
                cur += 1
            else:
                break

    habit.current_streak = cur
    habit.best_streak = max(habit.best_streak, best)
    habit.last_completed_date = latest
    habit.save(update_fields=['current_streak', 'best_streak', 'last_completed_date', 'updated_at'])


def build_productivity_metrics(user, *, days: int = 7) -> dict[str, Any]:
    today_local, tz_name = user_local_today(user)
    start_date = today_local - datetime.timedelta(days=max(0, days - 1))

    tasks = RoutineTask.objects.filter(
        user=user,
        task_date__range=(start_date, today_local),
        is_break=False,
    ).exclude(status='pending', user_approved=False)
    total_tasks = tasks.count()
    completed_tasks = tasks.filter(status='completed').count()
    skipped_tasks = tasks.filter(status='skipped').count()
    pending_tasks = tasks.filter(status__in=('pending', 'approved', 'in_progress')).count()
    effective_total = completed_tasks + pending_tasks
    completion_rate = round((completed_tasks / effective_total) * 100.0, 1) if effective_total else 0.0

    acts = DailyActivity.objects.filter(user=user, activity_date__range=(start_date, today_local))
    total_minutes = int(acts.aggregate(s=Sum('duration_minutes'))['s'] or 0)
    by_category = [
        {'category': row['category'], 'minutes': int(row['mins'] or 0), 'count': row['cnt']}
        for row in acts.values('category').annotate(mins=Sum('duration_minutes'), cnt=Count('id')).order_by('-mins')
    ]

    habits_active = list(UserHabit.objects.filter(user=user, status='active'))
    habit_done_cnt = HabitLog.objects.filter(
        user=user,
        habit__status='active',
        log_date__range=(start_date, today_local),
        completed=True,
    ).count()
    habit_expected = 0
    for hb in habits_active:
        if hb.frequency == 'weekly':
            habit_expected += max(1, round(days / 7.0))
        elif hb.frequency == 'custom' and isinstance(hb.custom_days, list) and hb.custom_days:
            # custom_days may contain weekday indices (0-6) or names ('mon', 'tue', ...)
            day_map = {'mon': 0, 'monday': 0, 'tue': 1, 'tuesday': 1, 'wed': 2, 'wednesday': 2, 'thu': 3, 'thursday': 3, 'fri': 4, 'friday': 4, 'sat': 5, 'saturday': 5, 'sun': 6, 'sunday': 6}
            allowed = set()
            for cd in hb.custom_days:
                if isinstance(cd, int) and 0 <= cd <= 6:
                    allowed.add(cd)
                elif isinstance(cd, str) and cd.strip().lower() in day_map:
                    allowed.add(day_map[cd.strip().lower()])
            if allowed:
                cnt_d = sum(1 for off in range(days) if (start_date + datetime.timedelta(days=off)).weekday() in allowed)
                habit_expected += max(1, cnt_d)
            else:
                habit_expected += days
        else:
            habit_expected += days
    habit_consistency = round(min(100.0, (habit_done_cnt / max(1, habit_expected)) * 100.0), 1) if habits_active else 0.0

    goals_active = list(UserGoal.objects.filter(user=user, status='active'))
    avg_goal_pct = round(sum(g.progress_pct for g in goals_active) / len(goals_active), 1) if goals_active else 0.0

    # Daily trend series for Recharts
    daily_series = []
    for d_off in range(days):
        d = start_date + datetime.timedelta(days=d_off)
        d_tasks = tasks.filter(task_date=d)
        d_planned = d_tasks.count()
        d_done = d_tasks.filter(status='completed').count()
        d_mins = int(acts.filter(activity_date=d).aggregate(s=Sum('duration_minutes'))['s'] or 0)
        d_habits = HabitLog.objects.filter(user=user, log_date=d, completed=True).count()
        daily_series.append({
            'date': d.isoformat(),
            'label': d.strftime('%b %d'),
            'planned_tasks': d_planned,
            'completed_tasks': d_done,
            'recorded_minutes': d_mins,
            'habits_completed': d_habits,
        })

    return {
        'period_days': days,
        'period_start': start_date.isoformat(),
        'period_end': today_local.isoformat(),
        'timezone': tz_name,
        'total_planned_tasks': total_tasks,
        'completed_tasks': completed_tasks,
        'pending_tasks': pending_tasks,
        'skipped_tasks': skipped_tasks,
        'completion_rate_pct': completion_rate,
        'recorded_minutes': total_minutes,
        'recorded_hours': round(total_minutes / 60.0, 2),
        'active_habits_count': len(habits_active),
        'habit_checkins_count': habit_done_cnt,
        'habit_consistency_pct': habit_consistency,
        'active_goals_count': len(goals_active),
        'average_goal_progress_pct': avg_goal_pct,
        'by_category': by_category,
        'daily_series': daily_series,
        'note': 'Metrics strictly reflect recorded tasks, habit check-ins, and logged activities; unrecorded time is never treated as inactivity.',
    }


def generate_productivity_insights(user, *, period_type: str = 'weekly') -> ProductivitySummary:
    days = 1 if period_type == 'daily' else (30 if period_type == 'monthly' else 7)
    metrics = build_productivity_metrics(user, days=days)
    summary_text = (
        f"Across {metrics['period_start']} to {metrics['period_end']}, you completed {metrics['completed_tasks']} of "
        f"{metrics['total_planned_tasks']} planned tasks ({metrics['completion_rate_pct']}%), logged "
        f"{metrics['recorded_hours']}h of recorded activities, and completed {metrics['habit_checkins_count']} habit check-ins."
    )
    recs = []
    if metrics['skipped_tasks'] > 0:
        recs.append(f"Review the {metrics['skipped_tasks']} skipped task(s) and resize durations or reschedule to lower-friction slots.")
    if metrics['active_habits_count'] > 0 and metrics['habit_consistency_pct'] < 70:
        recs.append('Set a fixed daily reminder time for your highest-priority habit to protect momentum.')
    if not recs:
        recs.append('Keep logging completed sessions and check-ins to surface clearer long-term patterns.')

    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true' and (metrics['total_planned_tasks'] or metrics['recorded_minutes']):
        prompt = (
            "Write a concise, supportive productivity summary based STRICTLY on these recorded metrics "
            "(never assume unrecorded hours mean inactivity, and never invent numbers):\n"
            f"{metrics}"
        )
        try:
            from google import genai
            from google.genai import types
            client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=7000))
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    resp = client.models.generate_content(model=mid, contents=prompt, config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=320))
                    txt = str(getattr(resp, 'text', '') or '').strip()
                    if txt:
                        summary_text = txt[:1500]
                        break
                except Exception:
                    continue
        except Exception:
            pass

    return ProductivitySummary.objects.create(
        user=user,
        period_type=period_type,
        period_start=datetime.date.fromisoformat(metrics['period_start']),
        period_end=datetime.date.fromisoformat(metrics['period_end']),
        metrics=metrics,
        summary_text=summary_text,
        recommendations=recs,
    )


def generate_journal_draft(user, *, entry_date: datetime.date | None = None, period_type: str = 'daily') -> dict[str, Any]:
    """
    Drafts a factual journal entry STRICTLY from user's real completed tasks, logged activities,
    habit check-ins, and conversation summaries on that period. Never invents events that did not occur.
    """
    today_local, tz_name = user_local_today(user)
    target = entry_date or today_local
    if period_type == 'weekly':
        start_d = target - datetime.timedelta(days=6)
    elif period_type == 'monthly':
        start_d = target - datetime.timedelta(days=29)
    else:
        start_d = target

    tasks_done = list(RoutineTask.objects.filter(user=user, task_date__range=(start_d, target), status='completed').values_list('title', 'category'))
    acts = list(DailyActivity.objects.filter(user=user, activity_date__range=(start_d, target)).values_list('title', 'duration_minutes', 'category'))
    habits_done = list(HabitLog.objects.filter(user=user, log_date__range=(start_d, target), completed=True).select_related('habit').values_list('habit__title', 'log_date'))
    conv_sums = list(
        ConversationSummary.objects.filter(
            user=user,
            updated_at__date__range=(start_d, target),
        ).order_by('-updated_at').values_list('summary_text', flat=True)[:3]
    )

    facts_lines = []
    if tasks_done:
        facts_lines.append('Completed tasks: ' + '; '.join(f'{t} ({c})' for t, c in tasks_done[:10]))
    if acts:
        facts_lines.append('Logged activities: ' + '; '.join(f'{t} ({m}m, {c})' for t, m, c in acts[:10]))
    if habits_done:
        facts_lines.append('Habit check-ins: ' + '; '.join(f'{h} on {d}' for h, d in habits_done[:10]))
    if conv_sums:
        facts_lines.append('Recent conversation topics: ' + ' | '.join(conv_sums[:2]))

    if not facts_lines:
        draft_txt = (
            f"Reflection for {target.strftime('%B %d, %Y')} ({tz_name}):\n\n"
            "No completed tasks, activities, or habit check-ins were recorded for this date yet. "
            "Use this space to capture key highlights, lessons, or intentions in your own words."
        )
    else:
        draft_txt = f"Summary for {target.strftime('%B %d, %Y')}:\n\n" + '\n'.join(f'- {ln}' for ln in facts_lines)
        gem_key = os.getenv('GEMINI_API_KEY', '').strip()
        if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true':
            prompt = (
                "Draft a warm, concise first-person daily journal reflection using ONLY these verified recorded facts. "
                "NEVER invent events, people, or activities not present in the facts:\n\n"
                + '\n'.join(facts_lines)
            )
            try:
                from google import genai
                from google.genai import types
                client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=7000))
                for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                    try:
                        resp = client.models.generate_content(model=mid, contents=prompt, config=types.GenerateContentConfig(temperature=0.3, max_output_tokens=450))
                        txt = str(getattr(resp, 'text', '') or '').strip()
                        if txt:
                            draft_txt = txt[:2500]
                            break
                    except Exception:
                        continue
            except Exception:
                pass

    return {
        'entry_date': target.isoformat(),
        'period_type': period_type,
        'title': f"{'Weekly' if period_type == 'weekly' else 'Daily'} Journal · {target.strftime('%b %d, %Y')}",
        'ai_draft': draft_txt,
        'facts_used': facts_lines,
    }
