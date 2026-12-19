import datetime
import json
import os
from zoneinfo import ZoneInfo

from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.analytics.telemetry import is_admin_user, record_activity_event
from apps.assistant.models import (
    ConsentPreference,
    ConversationSummary,
    DailyActivity,
    GoalMilestone,
    HabitLog,
    JournalEntry,
    MemoryVersion,
    ProductivitySummary,
    Reminder,
    ReminderDelivery,
    RoutineTask,
    UserGoal,
    UserHabit,
    UserMemory,
    UserRoutine,
)
from services.assistant_intelligence.analytics import (
    build_productivity_metrics,
    generate_journal_draft,
    generate_productivity_insights,
    recalculate_goal_progress,
    recalculate_habit_streaks,
)
from services.assistant_intelligence.memory import (
    PERSONALITY_PRESETS,
    delete_user_memory,
    get_or_create_assistant_profile,
    get_or_create_consent,
    get_structured_profile_facts,
    serialize_memory,
    upsert_user_memory,
    wipe_all_user_memories,
)
from services.assistant_intelligence.planner import (
    break_goal_into_tasks,
    generate_routine_plan,
    serialize_routine,
    serialize_task,
    task_has_conflict,
    user_local_today,
)
from services.assistant_intelligence.scheduler import (
    dispatch_due_reminders,
    parse_natural_reminder,
    run_opt_in_periodic_summaries,
)
from services.email_service import resend_configured


def _err(msg: str, code: int = 400):
    return Response({'error': msg}, status=code)


def _serialize_personality(p):
    return {
        'assistant_name': p.assistant_name or 'NexusAI',
        'personality_preset': p.personality_preset,
        'communication_style': p.communication_style,
        'tone': p.tone,
        'response_length': p.response_length,
        'preferred_language': p.preferred_language,
        'greeting_style': p.greeting_style,
        'characteristics': p.characteristics or [],
        'avatar_url': p.avatar_url,
        'custom_instructions': p.custom_instructions,
        'presets': PERSONALITY_PRESETS,
        'updated_at': p.updated_at.isoformat() if p.updated_at else None,
    }


def _serialize_consent(c: ConsentPreference):
    return {
        'memory_enabled': c.memory_enabled,
        'auto_memory_extraction': getattr(c, 'auto_memory_extraction', True),
        'chat_history_enabled': getattr(c, 'chat_history_enabled', True),
        'sensitive_memory_consent': c.sensitive_memory_consent,
        'activity_analysis_consent': c.activity_analysis_consent,
        'auto_daily_summary': c.auto_daily_summary,
        'auto_weekly_summary': c.auto_weekly_summary,
        'email_reminders_enabled': c.email_reminders_enabled,
        'browser_notifications_enabled': c.browser_notifications_enabled,
        'retention_policy': getattr(c, 'retention_policy', 'until_user_deletion') or 'until_user_deletion',
        'memory_retention_days': c.memory_retention_days,
        'updated_at': c.updated_at.isoformat() if c.updated_at else None,
    }


def _serialize_goal(g: UserGoal):
    ms = list(g.milestones.all())
    return {
        'id': g.id,
        'uuid': str(g.uuid),
        'title': g.title,
        'description': g.description,
        'category': g.category,
        'priority': g.priority,
        'status': g.status,
        'target_value': g.target_value,
        'current_value': g.current_value,
        'unit': g.unit,
        'progress_pct': round(float(g.progress_pct or 0.0), 1),
        'deadline': g.deadline.isoformat() if g.deadline else None,
        'milestones': [
            {
                'id': m.id,
                'title': m.title,
                'is_completed': m.is_completed,
                'completed_at': m.completed_at.isoformat() if m.completed_at else None,
                'due_date': m.due_date.isoformat() if m.due_date else None,
            }
            for m in ms
        ],
        'updated_at': g.updated_at.isoformat() if g.updated_at else None,
    }


def _serialize_habit(h: UserHabit, today_local: datetime.date):
    logs_30 = list(
        HabitLog.objects.filter(
            habit=h,
            log_date__gte=today_local - datetime.timedelta(days=29),
        ).order_by('-log_date')
    )
    done_today = any(lg.log_date == today_local and lg.completed for lg in logs_30)
    return {
        'id': h.id,
        'uuid': str(h.uuid),
        'goal_id': h.goal_id,
        'title': h.title,
        'category': h.category,
        'frequency': h.frequency,
        'custom_days': h.custom_days or [],
        'target_count': h.target_count,
        'unit': h.unit,
        'reminder_time': h.reminder_time,
        'status': h.status,
        'current_streak': h.current_streak,
        'best_streak': h.best_streak,
        'last_completed_date': h.last_completed_date.isoformat() if h.last_completed_date else None,
        'completed_today': done_today,
        'history_30d': [
            {
                'date': lg.log_date.isoformat(),
                'completed': lg.completed,
                'value_logged': lg.value_logged,
                'note': lg.note,
            }
            for lg in logs_30
        ],
    }


def _serialize_reminder(rem: Reminder):
    try:
        local_dt = rem.remind_at.astimezone(ZoneInfo(rem.timezone_name or 'UTC'))
        local_str = local_dt.strftime('%Y-%m-%d %H:%M')
    except Exception:
        local_str = rem.remind_at.isoformat()
    return {
        'id': rem.id,
        'uuid': str(rem.uuid),
        'title': rem.title,
        'message': rem.message,
        'category': rem.category,
        'remind_at': rem.remind_at.isoformat(),
        'remind_at_local': local_str,
        'timezone_name': rem.timezone_name,
        'recurrence': rem.recurrence,
        'channels': rem.channels or ['in_app'],
        'status': rem.status,
        'snoozed_until': rem.snoozed_until.isoformat() if rem.snoozed_until else None,
        'last_triggered_at': rem.last_triggered_at.isoformat() if rem.last_triggered_at else None,
    }


def _serialize_journal(j: JournalEntry):
    return {
        'id': j.id,
        'uuid': str(j.uuid),
        'entry_date': j.entry_date.isoformat(),
        'title': j.title,
        'content': j.content,
        'ai_draft': j.ai_draft,
        'is_ai_assisted': j.is_ai_assisted,
        'user_approved': j.user_approved,
        'mood': j.mood,
        'tags': j.tags or [],
        'period_type': j.period_type,
        'updated_at': j.updated_at.isoformat() if j.updated_at else None,
    }


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def assistant_overview(r):
    dispatch_due_reminders(user=r.user, max_batch=10)
    today_local, tz_name = user_local_today(r.user)
    prof = get_or_create_assistant_profile(r.user)
    consent = get_or_create_consent(r.user)

    today_tasks = [
        serialize_task(t)
        for t in RoutineTask.objects.filter(user=r.user, task_date=today_local).exclude(status='skipped')[:20]
    ]
    upcoming_reminders = [
        _serialize_reminder(x)
        for x in Reminder.objects.filter(user=r.user, status__in=('scheduled', 'snoozed')).order_by('remind_at')[:8]
    ]
    active_goals = [_serialize_goal(g) for g in UserGoal.objects.filter(user=r.user, status='active')[:6]]
    active_habits = [_serialize_habit(h, today_local) for h in UserHabit.objects.filter(user=r.user, status='active')[:8]]
    recent_activities = [
        {
            'id': a.id,
            'title': a.title,
            'category': a.category,
            'activity_date': a.activity_date.isoformat(),
            'duration_minutes': a.duration_minutes,
            'source_type': a.source_type,
        }
        for a in DailyActivity.objects.filter(user=r.user).order_by('-activity_date', '-id')[:8]
    ]
    latest_journal = JournalEntry.objects.filter(user=r.user).order_by('-entry_date').first()
    metrics = build_productivity_metrics(r.user, days=7)

    try:
        hr = timezone.now().astimezone(ZoneInfo(tz_name)).hour
    except Exception:
        hr = timezone.now().hour
    part_of_day = 'Good morning' if hr < 12 else ('Good afternoon' if hr < 18 else 'Good evening')
    display_user = r.user.first_name or r.user.email.split('@')[0] or 'there'

    return Response({
        'greeting': f"{part_of_day}, {display_user}",
        'today_local': today_local.isoformat(),
        'timezone': tz_name,
        'personality': _serialize_personality(prof),
        'consent': _serialize_consent(consent),
        'memories_count': UserMemory.objects.filter(user=r.user, is_active=True).count(),
        'today_tasks': today_tasks,
        'upcoming_reminders': upcoming_reminders,
        'active_goals': active_goals,
        'active_habits': active_habits,
        'recent_activities': recent_activities,
        'latest_journal': _serialize_journal(latest_journal) if latest_journal else None,
        'productivity_7d': metrics,
        'scheduler_status': {
            'cron_secret_configured': bool(os.getenv('CRON_SECRET', '').strip()),
            'email_delivery_ready': resend_configured(),
        },
    })


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST', 'DELETE'])
def assistant_memories_view(r):
    if r.method == 'GET':
        q = str(r.query_params.get('q', '')).strip().lower()
        cat = str(r.query_params.get('category', '')).strip().lower()
        qs = UserMemory.objects.filter(user=r.user, is_active=True)
        if cat and cat != 'all':
            qs = qs.filter(category=cat)
        items = list(qs.order_by('-updated_at')[:120])
        if q:
            items = [m for m in items if q in m.content.lower() or q in m.category.lower() or q in m.memory_key.lower()]
        today_local, _ = user_local_today(r.user)
        return Response({
            'memories': [serialize_memory(m) for m in items],
            'profile_facts': get_structured_profile_facts(r.user, today_local=today_local),
            'consent': _serialize_consent(get_or_create_consent(r.user)),
            'total_count': UserMemory.objects.filter(user=r.user, is_active=True).count(),
        })

    if r.method == 'DELETE':
        if not bool(r.data.get('confirm')):
            return _err('Confirm bulk deletion by passing confirm=true.', 400)
        res = wipe_all_user_memories(r.user)
        record_activity_event(request=r, user=r.user, category='privacy', action='assistant.memories_wiped', feature='assistant_memory', metadata=res)
        return Response({'status': 'wiped', **res})

    content = str(r.data.get('content', '')).strip()
    cat = str(r.data.get('category', 'general')).strip().lower()
    mkey = str(r.data.get('memory_key', '')).strip()
    res = upsert_user_memory(
        r.user,
        content,
        category=cat,
        memory_key=mkey,
        confidence=float(r.data.get('confidence') or 0.95),
        source_type='explicit',
        allow_sensitive=bool(r.data.get('allow_sensitive')),
    )
    if not res.get('saved'):
        return _err(res.get('message') or res.get('reason') or 'Unable to save memory.', 400)
    return Response(res, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_memory_detail(r, pk):
    mem = UserMemory.objects.filter(user=r.user, pk=pk).first()
    if not mem:
        return _err('Memory not found.', 404)
    if r.method == 'DELETE':
        res = delete_user_memory(r.user, mem.id)
        return Response({'status': 'deleted', **res})

    new_content = str(r.data.get('content', mem.content)).strip()
    new_cat = str(r.data.get('category', mem.category)).strip().lower()
    res = upsert_user_memory(
        r.user,
        new_content,
        category=new_cat,
        memory_key=mem.memory_key,
        source_type='corrected',
    )
    if not res.get('saved'):
        return _err(res.get('message') or 'Failed to update memory.', 400)
    return Response(res)


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def assistant_memory_versions(r, pk):
    mem = UserMemory.objects.filter(user=r.user, pk=pk).first()
    if not mem:
        return _err('Memory not found.', 404)
    versions = list(MemoryVersion.objects.filter(user=r.user, memory=mem).order_by('-version_number', '-id')[:40])
    return Response({
        'memory': serialize_memory(mem),
        'versions': [
            {
                'id': ver.id,
                'version_number': ver.version_number,
                'previous_content': ver.previous_content,
                'new_content': ver.new_content,
                'previous_structured_value': ver.previous_structured_value or {},
                'new_structured_value': ver.new_structured_value or {},
                'change_reason': ver.change_reason,
                'source_message_id': ver.source_message_id,
                'created_at': ver.created_at.isoformat() if ver.created_at else None,
            }
            for ver in versions
        ],
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def assistant_memories_export(r):
    items = [serialize_memory(m) for m in UserMemory.objects.filter(user=r.user, is_active=True).order_by('-updated_at')]
    payload = json.dumps({'exported_at': timezone.now().isoformat(), 'memories': items}, indent=2, ensure_ascii=False)
    resp = HttpResponse(payload, content_type='application/json; charset=utf-8')
    resp['Content-Disposition'] = 'attachment; filename="nexusai-memories.json"'
    return resp


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH'])
def assistant_personality_view(r):
    prof = get_or_create_assistant_profile(r.user)
    if r.method == 'GET':
        return Response(_serialize_personality(prof))

    d = r.data or {}
    if 'assistant_name' in d:
        nm = str(d.get('assistant_name') or 'NexusAI').strip()[:64] or 'NexusAI'
        prof.assistant_name = nm
        upsert_user_memory(r.user, f"The user assigned the assistant's name as {nm}.", category='assistant_name', memory_key='assistant_name', source_type='explicit')
    if 'personality_preset' in d and d['personality_preset'] in PERSONALITY_PRESETS:
        preset = d['personality_preset']
        prof.personality_preset = preset
        if preset != 'custom' and 'communication_style' not in d:
            prof.communication_style = PERSONALITY_PRESETS[preset]['communication_style']
            prof.tone = PERSONALITY_PRESETS[preset]['tone']
            prof.characteristics = PERSONALITY_PRESETS[preset]['characteristics']
    for fld in ('communication_style', 'tone', 'response_length', 'preferred_language', 'greeting_style', 'avatar_url', 'custom_instructions'):
        if fld in d:
            setattr(prof, fld, str(d.get(fld) or '').strip())
    if 'characteristics' in d and isinstance(d['characteristics'], list):
        prof.characteristics = [str(x).strip()[:40] for x in d['characteristics'] if str(x).strip()][:12]
    prof.save()
    return Response(_serialize_personality(prof))


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH', 'DELETE'])
def assistant_consent_view(r):
    cp = get_or_create_consent(r.user)
    if r.method == 'GET':
        return Response(_serialize_consent(cp))
    if r.method == 'DELETE':
        if not bool(r.data.get('confirm')):
            return _err('Confirm assistant data deletion with confirm=true.', 400)
        wipe_all_user_memories(r.user)
        DailyActivity.objects.filter(user=r.user).delete()
        ProductivitySummary.objects.filter(user=r.user).delete()
        JournalEntry.objects.filter(user=r.user).delete()
        return Response({'status': 'cleared'})

    d = r.data or {}
    for b_fld in (
        'memory_enabled',
        'auto_memory_extraction',
        'chat_history_enabled',
        'sensitive_memory_consent',
        'activity_analysis_consent',
        'auto_daily_summary',
        'auto_weekly_summary',
        'email_reminders_enabled',
        'browser_notifications_enabled',
    ):
        if b_fld in d:
            setattr(cp, b_fld, bool(d[b_fld]))
    if 'memory_retention_days' in d:
        try:
            cp.memory_retention_days = max(7, min(3650, int(d['memory_retention_days'])))
        except Exception:
            pass
    cp.save()
    return Response(_serialize_consent(cp))


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_tasks_view(r):
    if r.method == 'GET':
        qs = RoutineTask.objects.filter(user=r.user)
        d_str = r.query_params.get('date')
        start_s = r.query_params.get('start')
        end_s = r.query_params.get('end')
        if d_str:
            try:
                qs = qs.filter(task_date=datetime.date.fromisoformat(d_str[:10]))
            except ValueError:
                pass
        elif start_s and end_s:
            try:
                qs = qs.filter(task_date__range=(datetime.date.fromisoformat(start_s[:10]), datetime.date.fromisoformat(end_s[:10])))
            except ValueError:
                pass
        return Response({'tasks': [serialize_task(t) for t in qs[:120]]})

    d = r.data or {}
    title = str(d.get('title', '')).strip()[:180]
    if not title:
        return _err('Task title is required.')
    today_local, _ = user_local_today(r.user)
    try:
        t_date = datetime.date.fromisoformat(str(d.get('task_date') or today_local.isoformat())[:10])
    except ValueError:
        t_date = today_local

    st = et = None
    if d.get('start_time'):
        try:
            hh, mm = map(int, str(d['start_time'])[:5].split(':'))
            st = datetime.time(hh, mm)
        except Exception:
            pass
    if d.get('end_time'):
        try:
            hh, mm = map(int, str(d['end_time'])[:5].split(':'))
            et = datetime.time(hh, mm)
        except Exception:
            pass

    if st and et and st >= et:
        return _err('end_time must be after start_time.')

    try:
        est_mins = max(5, min(600, int(d.get('estimated_minutes') or 30)))
    except (ValueError, TypeError):
        return _err('estimated_minutes must be a valid number.')

    conflicts = task_has_conflict(r.user, t_date, st, et)
    goal = UserGoal.objects.filter(user=r.user, pk=d.get('goal_id')).first() if d.get('goal_id') else None
    habit = UserHabit.objects.filter(user=r.user, pk=d.get('habit_id')).first() if d.get('habit_id') else None
    rt = RoutineTask.objects.create(
        user=r.user,
        goal=goal,
        habit=habit,
        title=title,
        description=str(d.get('description', ''))[:500],
        category=str(d.get('category', 'work'))[:32],
        priority=str(d.get('priority', 'medium')) if d.get('priority') in ('low', 'medium', 'high', 'urgent') else 'medium',
        task_date=t_date,
        start_time=st,
        end_time=et,
        estimated_minutes=est_mins,
        recurrence=str(d.get('recurrence', 'none'))[:16],
        is_break=bool(d.get('is_break', False)),
        status='approved',
        user_approved=True,
    )
    if goal:
        recalculate_goal_progress(goal)
    return Response({'task': serialize_task(rt), 'conflicts': conflicts}, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_task_detail(r, pk):
    rt = RoutineTask.objects.filter(user=r.user, pk=pk).first()
    if not rt:
        return _err('Task not found.', 404)
    if r.method == 'DELETE':
        linked_goal = rt.goal
        DailyActivity.objects.filter(user=r.user, task=rt, source_type='task_completed').delete()
        rt.delete()
        if linked_goal:
            recalculate_goal_progress(linked_goal)
        return Response({'status': 'deleted'})

    d = r.data or {}
    if 'title' in d:
        rt.title = str(d['title']).strip()[:180] or rt.title
    if 'description' in d:
        rt.description = str(d['description'])[:500]
    if 'category' in d:
        rt.category = str(d['category'])[:32]
    if 'priority' in d and d['priority'] in ('low', 'medium', 'high', 'urgent'):
        rt.priority = d['priority']
    if 'task_date' in d:
        try:
            rt.task_date = datetime.date.fromisoformat(str(d['task_date'])[:10])
        except ValueError:
            pass
    for tf in ('start_time', 'end_time'):
        if tf in d:
            val = d[tf]
            if not val:
                setattr(rt, tf, None)
            else:
                try:
                    hh, mm = map(int, str(val)[:5].split(':'))
                    setattr(rt, tf, datetime.time(hh, mm))
                except Exception:
                    pass
    if rt.start_time and rt.end_time and rt.start_time >= rt.end_time:
        return _err('end_time must be after start_time.')
    if 'estimated_minutes' in d:
        try:
            rt.estimated_minutes = max(5, min(600, int(d['estimated_minutes'])))
        except (ValueError, TypeError):
            return _err('estimated_minutes must be a valid number.')
    if 'actual_minutes' in d:
        try:
            rt.actual_minutes = max(0, min(600, int(d['actual_minutes'])))
        except (ValueError, TypeError):
            return _err('actual_minutes must be a valid number.')
    if 'order_index' in d:
        try:
            rt.order_index = max(0, int(d['order_index']))
        except (ValueError, TypeError):
            pass
    if 'user_approved' in d:
        rt.user_approved = bool(d['user_approved'])
    if 'status' in d and d['status'] in ('pending', 'approved', 'in_progress', 'completed', 'skipped'):
        prev_st = rt.status
        rt.status = d['status']
        if d['status'] == 'completed':
            rt.completed_at = timezone.now()
            rt.user_approved = True
            if prev_st != 'completed' and not DailyActivity.objects.filter(user=r.user, task=rt).exists():
                DailyActivity.objects.create(
                    user=r.user,
                    goal=rt.goal,
                    task=rt,
                    title=rt.title,
                    category=rt.category[:32] or 'working',
                    activity_date=rt.task_date,
                    duration_minutes=rt.actual_minutes or rt.estimated_minutes or 30,
                    source_type='task_completed',
                )
        elif prev_st == 'completed' and d['status'] != 'completed':
            rt.completed_at = None
            DailyActivity.objects.filter(user=r.user, task=rt, source_type='task_completed').delete()
    conflicts = task_has_conflict(r.user, rt.task_date, rt.start_time, rt.end_time, exclude_task_id=rt.id)
    rt.save()
    if rt.goal_id:
        recalculate_goal_progress(rt.goal)
    return Response({'task': serialize_task(rt), 'conflicts': conflicts})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_routines_view(r):
    if r.method == 'GET':
        items = UserRoutine.objects.filter(user=r.user).order_by('-routine_date', '-created_at')[:15]
        return Response({'routines': [serialize_routine(x) for x in items]})

    d = r.data or {}
    today_local, _ = user_local_today(r.user)
    target_date = today_local
    if d.get('date'):
        try:
            target_date = datetime.date.fromisoformat(str(d['date'])[:10])
        except ValueError:
            pass
    scope = str(d.get('scope', 'daily'))
    if scope not in ('daily', 'weekly', 'monthly'):
        scope = 'daily'
    plan = generate_routine_plan(
        r.user,
        target_date=target_date,
        scope=scope,
        focus_note=str(d.get('focus_note', '')).strip(),
        auto_approve=bool(d.get('approve', False)),
    )
    return Response(plan, status=201)


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def assistant_routine_approve(r, pk):
    rt = UserRoutine.objects.filter(user=r.user, pk=pk).first()
    if not rt:
        return _err('Routine not found.', 404)
    rt.status = 'approved'
    rt.save(update_fields=['status', 'updated_at'])
    rt.tasks.filter(status='pending').update(status='approved', user_approved=True)
    return Response({'routine': serialize_routine(rt), 'tasks': [serialize_task(t) for t in rt.tasks.all()]})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_reminders_view(r):
    if r.method == 'GET':
        dispatch_due_reminders(user=r.user, max_batch=10)
        items = Reminder.objects.filter(user=r.user).order_by('status', 'remind_at')[:50]
        deliveries = ReminderDelivery.objects.filter(user=r.user).order_by('-triggered_at')[:25]
        return Response({
            'reminders': [_serialize_reminder(x) for x in items],
            'deliveries': [
                {
                    'id': dl.id,
                    'reminder_id': dl.reminder_id,
                    'channel': dl.channel,
                    'status': dl.status,
                    'detail': dl.detail,
                    'triggered_at': dl.triggered_at.isoformat(),
                }
                for dl in deliveries
            ],
            'scheduler': {
                'cron_secret_configured': bool(os.getenv('CRON_SECRET', '').strip()),
                'email_ready': resend_configured(),
                'in_app_ready': True,
            },
        })

    d = r.data or {}
    nl_text = str(d.get('natural_text', '')).strip()
    if nl_text and not d.get('remind_at'):
        parsed = parse_natural_reminder(nl_text, r.user)
        title = parsed['title']
        remind_at = parsed['remind_at']
        tz_name = parsed['timezone_name']
        rec = parsed['recurrence']
    else:
        title = str(d.get('title', '')).strip()[:180]
        if not title:
            return _err('Reminder title is required.')
        _, default_tz = user_local_today(r.user)
        tz_name = str(d.get('timezone_name') or default_tz)[:64]
        raw_dt = str(d.get('remind_at') or '').strip()
        try:
            dt = datetime.datetime.fromisoformat(raw_dt.replace('Z', '+00:00'))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=ZoneInfo(tz_name))
            remind_at = dt.astimezone(datetime.timezone.utc)
        except Exception:
            return _err('Invalid remind_at date/time format.')
        rec = str(d.get('recurrence', 'none')) if d.get('recurrence') in ('none', 'hourly', 'every_2_hours', 'daily', 'weekly', 'monthly') else 'none'

    channels = d.get('channels') if isinstance(d.get('channels'), list) else ['in_app', 'email', 'browser']
    rem = Reminder.objects.create(
        user=r.user,
        title=title,
        message=str(d.get('message', ''))[:400],
        category=str(d.get('category', 'recurring' if rec != 'none' else 'one_time'))[:24],
        remind_at=remind_at,
        timezone_name=tz_name,
        recurrence=rec,
        channels=channels,
        status='scheduled',
    )
    return Response({'reminder': _serialize_reminder(rem)}, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_reminder_detail(r, pk):
    rem = Reminder.objects.filter(user=r.user, pk=pk).first()
    if not rem:
        return _err('Reminder not found.', 404)
    if r.method == 'DELETE':
        rem.delete()
        return Response({'status': 'deleted'})

    d = r.data or {}
    action = str(d.get('action', '')).strip().lower()
    if action == 'snooze':
        mins = max(5, min(1440, int(d.get('minutes') or 15)))
        rem.remind_at = timezone.now() + datetime.timedelta(minutes=mins)
        rem.snoozed_until = rem.remind_at
        rem.status = 'snoozed'
    elif action == 'cancel':
        rem.status = 'cancelled'
    else:
        if 'title' in d:
            rem.title = str(d['title']).strip()[:180] or rem.title
        if 'status' in d and d['status'] in ('scheduled', 'cancelled'):
            rem.status = d['status']
        if 'remind_at' in d:
            try:
                dt = datetime.datetime.fromisoformat(str(d['remind_at']).replace('Z', '+00:00'))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=ZoneInfo(rem.timezone_name or 'UTC'))
                rem.remind_at = dt.astimezone(datetime.timezone.utc)
                rem.status = 'scheduled'
            except Exception:
                return _err('Invalid remind_at value.')
    rem.save()
    return Response({'reminder': _serialize_reminder(rem)})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def assistant_reminders_due(r):
    res = dispatch_due_reminders(user=r.user, max_batch=20)
    return Response(res)


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([AllowAny])
def assistant_scheduler_tick(r):
    """
    Persistent free-tier cron endpoint for Supabase pg_cron (`net.http_post`), Render Cron, or GitHub Actions.
    Authorizes strictly via `CRON_SECRET` Bearer/Header token OR verified Administrator session.
    Processes due reminders & opt-in summaries even while users are logged out.
    """
    expected = os.getenv('CRON_SECRET', '').strip()
    auth_hdr = r.META.get('HTTP_AUTHORIZATION', '')
    cron_hdr = r.META.get('HTTP_X_CRON_SECRET', '')
    bearer = auth_hdr[7:].strip() if auth_hdr.startswith('Bearer ') else ''
    secret_ok = bool(expected and (bearer == expected or cron_hdr == expected))
    admin_ok = bool(r.user and r.user.is_authenticated and is_admin_user(r.user))
    if not (secret_ok or admin_ok):
        return Response({'error': 'Unauthorized scheduler tick.'}, status=403)

    rem_res = dispatch_due_reminders(max_batch=50)
    sum_res = run_opt_in_periodic_summaries(max_users=20)
    return Response({'reminders': rem_res, 'summaries': sum_res})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_goals_view(r):
    if r.method == 'GET':
        items = UserGoal.objects.filter(user=r.user).prefetch_related('milestones')
        return Response({'goals': [_serialize_goal(g) for g in items]})

    d = r.data or {}
    title = str(d.get('title', '')).strip()[:160]
    if not title:
        return _err('Goal title is required.')
    deadline = None
    if d.get('deadline'):
        try:
            deadline = datetime.date.fromisoformat(str(d['deadline'])[:10])
        except ValueError:
            pass
    g = UserGoal.objects.create(
        user=r.user,
        title=title,
        description=str(d.get('description', ''))[:600],
        category=str(d.get('category', 'personal')) if d.get('category') in dict(UserGoal.CATEGORY_CHOICES) else 'personal',
        priority=str(d.get('priority', 'medium')) if d.get('priority') in ('low', 'medium', 'high') else 'medium',
        target_value=float(d.get('target_value') or 100.0),
        current_value=float(d.get('current_value') or 0.0),
        unit=str(d.get('unit') or '%')[:24],
        deadline=deadline,
    )
    for idx, mt in enumerate(d.get('milestones') or []):
        m_title = str(mt.get('title') if isinstance(mt, dict) else mt).strip()[:180]
        if m_title:
            GoalMilestone.objects.create(goal=g, title=m_title, order_index=idx)
    recalculate_goal_progress(g)
    return Response({'goal': _serialize_goal(g)}, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_goal_detail(r, pk):
    g = UserGoal.objects.filter(user=r.user, pk=pk).first()
    if not g:
        return _err('Goal not found.', 404)
    if r.method == 'DELETE':
        g.delete()
        return Response({'status': 'deleted'})

    d = r.data or {}
    for fld in ('title', 'description', 'unit'):
        if fld in d:
            setattr(g, fld, str(d[fld] or '').strip())
    if 'category' in d and d['category'] in dict(UserGoal.CATEGORY_CHOICES):
        g.category = d['category']
    if 'status' in d and d['status'] in dict(UserGoal.STATUS_CHOICES):
        g.status = d['status']
    if 'current_value' in d:
        g.current_value = float(d['current_value'])
    if 'target_value' in d:
        g.target_value = max(1.0, float(d['target_value']))
    if 'deadline' in d:
        if not d['deadline']:
            g.deadline = None
        else:
            try:
                g.deadline = datetime.date.fromisoformat(str(d['deadline'])[:10])
            except ValueError:
                pass
    g.save()
    recalculate_goal_progress(g)
    return Response({'goal': _serialize_goal(g)})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def assistant_goal_breakdown(r, pk):
    g = UserGoal.objects.filter(user=r.user, pk=pk).first()
    if not g:
        return _err('Goal not found.', 404)
    res = break_goal_into_tasks(g, r.user)
    recalculate_goal_progress(g)
    return Response({'goal': _serialize_goal(g), **res})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def assistant_goal_milestone_toggle(r, pk, mid):
    g = UserGoal.objects.filter(user=r.user, pk=pk).first()
    if not g:
        return _err('Goal not found.', 404)
    ms = GoalMilestone.objects.filter(goal=g, pk=mid).first()
    if not ms:
        return _err('Milestone not found.', 404)
    ms.is_completed = not ms.is_completed
    ms.completed_at = timezone.now() if ms.is_completed else None
    ms.save(update_fields=['is_completed', 'completed_at'])
    recalculate_goal_progress(g)
    return Response({'goal': _serialize_goal(g)})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_habits_view(r):
    today_local, _ = user_local_today(r.user)
    if r.method == 'GET':
        items = UserHabit.objects.filter(user=r.user).order_by('status', '-current_streak')
        return Response({'habits': [_serialize_habit(h, today_local) for h in items]})

    d = r.data or {}
    title = str(d.get('title', '')).strip()[:160]
    if not title:
        return _err('Habit title is required.')
    goal = UserGoal.objects.filter(user=r.user, pk=d.get('goal_id')).first() if d.get('goal_id') else None
    hb = UserHabit.objects.create(
        user=r.user,
        goal=goal,
        title=title,
        category=str(d.get('category', 'health'))[:32],
        frequency=str(d.get('frequency', 'daily')) if d.get('frequency') in ('daily', 'weekly', 'custom') else 'daily',
        custom_days=d.get('custom_days') if isinstance(d.get('custom_days'), list) else [],
        target_count=max(1.0, float(d.get('target_count') or 1.0)),
        unit=str(d.get('unit', 'times'))[:24],
        reminder_time=str(d.get('reminder_time', ''))[:10],
    )
    return Response({'habit': _serialize_habit(hb, today_local)}, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_habit_detail(r, pk):
    hb = UserHabit.objects.filter(user=r.user, pk=pk).first()
    if not hb:
        return _err('Habit not found.', 404)
    if r.method == 'DELETE':
        hb.delete()
        return Response({'status': 'deleted'})

    today_local, _ = user_local_today(r.user)
    d = r.data or {}
    for fld in ('title', 'category', 'unit', 'reminder_time'):
        if fld in d:
            setattr(hb, fld, str(d[fld] or '').strip())
    if 'frequency' in d and d['frequency'] in ('daily', 'weekly', 'custom'):
        hb.frequency = d['frequency']
    if 'status' in d and d['status'] in ('active', 'paused', 'archived'):
        hb.status = d['status']
    if 'target_count' in d:
        hb.target_count = max(1.0, float(d['target_count']))
    hb.save()
    return Response({'habit': _serialize_habit(hb, today_local)})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def assistant_habit_checkin(r, pk):
    hb = UserHabit.objects.filter(user=r.user, pk=pk).first()
    if not hb:
        return _err('Habit not found.', 404)
    today_local, _ = user_local_today(r.user)
    d = r.data or {}
    log_date = today_local
    if d.get('log_date'):
        try:
            log_date = datetime.date.fromisoformat(str(d['log_date'])[:10])
        except ValueError:
            pass
    completed = bool(d.get('completed', True))
    try:
        val_logged = max(0.0, float(d.get('value_logged') or hb.target_count or 1.0))
    except (ValueError, TypeError):
        return _err('value_logged must be a valid number.')
    HabitLog.objects.update_or_create(
        habit=hb,
        log_date=log_date,
        defaults={
            'user': r.user,
            'completed': completed,
            'value_logged': val_logged,
            'note': str(d.get('note', ''))[:240],
            'source': 'manual_checkin',
        },
    )
    recalculate_habit_streaks(hb, ref_date=today_local)
    return Response({'habit': _serialize_habit(hb, today_local)})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_journal_view(r):
    if r.method == 'GET':
        q = str(r.query_params.get('q', '')).strip().lower()
        entries = list(JournalEntry.objects.filter(user=r.user).order_by('-entry_date', '-updated_at')[:60])
        if q:
            entries = [e for e in entries if q in e.title.lower() or q in e.content.lower() or q in ' '.join(e.tags or []).lower()]
        return Response({'entries': [_serialize_journal(e) for e in entries]})

    d = r.data or {}
    today_local, _ = user_local_today(r.user)
    try:
        entry_date = datetime.date.fromisoformat(str(d.get('entry_date') or today_local.isoformat())[:10])
    except ValueError:
        entry_date = today_local
    p_type = str(d.get('period_type', 'daily')) if d.get('period_type') in ('daily', 'weekly', 'monthly') else 'daily'

    if d.get('mode') == 'ai_draft':
        draft = generate_journal_draft(r.user, entry_date=entry_date, period_type=p_type)
        je, _ = JournalEntry.objects.update_or_create(
            user=r.user,
            entry_date=entry_date,
            period_type=p_type,
            defaults={
                'title': draft['title'][:180],
                'ai_draft': draft['ai_draft'],
                'is_ai_assisted': True,
                'user_approved': False,
            },
        )
        return Response({'entry': _serialize_journal(je), 'facts_used': draft['facts_used']}, status=201)

    je = JournalEntry.objects.create(
        user=r.user,
        entry_date=entry_date,
        title=str(d.get('title') or f'Journal · {entry_date.isoformat()}')[:180],
        content=str(d.get('content') or ''),
        mood=str(d.get('mood') or '')[:32],
        tags=d.get('tags') if isinstance(d.get('tags'), list) else [],
        period_type=p_type,
        user_approved=True,
    )
    return Response({'entry': _serialize_journal(je)}, status=201)


@extend_schema(methods=['PATCH', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def assistant_journal_detail(r, pk):
    je = JournalEntry.objects.filter(user=r.user, pk=pk).first()
    if not je:
        return _err('Journal entry not found.', 404)
    if r.method == 'DELETE':
        je.delete()
        return Response({'status': 'deleted'})

    d = r.data or {}
    for fld in ('title', 'content', 'mood'):
        if fld in d:
            setattr(je, fld, str(d[fld] or ''))
    if 'tags' in d and isinstance(d['tags'], list):
        je.tags = [str(t).strip()[:32] for t in d['tags'] if str(t).strip()][:12]
    if 'user_approved' in d:
        je.user_approved = bool(d['user_approved'])
        if je.user_approved and not je.content and je.ai_draft:
            je.content = je.ai_draft
    je.save()
    return Response({'entry': _serialize_journal(je)})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def assistant_journal_export(r):
    entries = JournalEntry.objects.filter(user=r.user).order_by('-entry_date')
    lines = ['# NexusAI Private Journal Export\n']
    for e in entries:
        lines.append(f"## {e.entry_date} — {e.title}")
        if e.mood:
            lines.append(f"**Mood:** {e.mood}")
        lines.append(e.content or e.ai_draft or '')
        lines.append('\n---\n')
    resp = HttpResponse('\n'.join(lines), content_type='text/markdown; charset=utf-8')
    resp['Content-Disposition'] = 'attachment; filename="nexusai-journal.md"'
    return resp


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def assistant_activities_view(r):
    if r.method == 'GET':
        items = DailyActivity.objects.filter(user=r.user).order_by('-activity_date', '-created_at')[:80]
        return Response({
            'activities': [
                {
                    'id': a.id,
                    'title': a.title,
                    'category': a.category,
                    'activity_date': a.activity_date.isoformat(),
                    'duration_minutes': a.duration_minutes,
                    'source_type': a.source_type,
                    'notes': a.notes,
                    'goal_id': a.goal_id,
                }
                for a in items
            ]
        })

    d = r.data or {}
    title = str(d.get('title', '')).strip()[:180]
    if not title:
        return _err('Activity title is required.')
    today_local, _ = user_local_today(r.user)
    try:
        a_date = datetime.date.fromisoformat(str(d.get('activity_date') or today_local.isoformat())[:10])
    except ValueError:
        a_date = today_local
    goal = UserGoal.objects.filter(user=r.user, pk=d.get('goal_id')).first() if d.get('goal_id') else None
    act = DailyActivity.objects.create(
        user=r.user,
        goal=goal,
        title=title,
        category=str(d.get('category', 'working'))[:32],
        activity_date=a_date,
        duration_minutes=max(1, min(960, int(d.get('duration_minutes') or 30))),
        source_type='user_reported',
        notes=str(d.get('notes', ''))[:500],
    )
    if goal:
        recalculate_goal_progress(goal)
    return Response({'activity': {'id': act.id, 'title': act.title, 'duration_minutes': act.duration_minutes, 'activity_date': act.activity_date.isoformat()}}, status=201)


@extend_schema(methods=['DELETE'], responses=OpenApiTypes.OBJECT)
@api_view(['DELETE'])
def assistant_activity_detail(r, pk):
    act = DailyActivity.objects.filter(user=r.user, pk=pk).first()
    if not act:
        return _err('Activity not found.', 404)
    act.delete()
    return Response({'status': 'deleted'})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST', 'DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST', 'DELETE'])
def assistant_productivity_view(r):
    if r.method == 'DELETE':
        DailyActivity.objects.filter(user=r.user).delete()
        ProductivitySummary.objects.filter(user=r.user).delete()
        return Response({'status': 'deleted'})

    if r.method == 'POST':
        p_type = str(r.data.get('period_type', 'weekly'))
        if p_type not in ('daily', 'weekly', 'monthly'):
            p_type = 'weekly'
        ps = generate_productivity_insights(r.user, period_type=p_type)
        return Response({
            'summary': {
                'id': ps.id,
                'period_type': ps.period_type,
                'period_start': ps.period_start.isoformat(),
                'period_end': ps.period_end.isoformat(),
                'summary_text': ps.summary_text,
                'recommendations': ps.recommendations,
                'metrics': ps.metrics,
            }
        }, status=201)

    days = max(1, min(90, int(r.query_params.get('days', 7))))
    metrics = build_productivity_metrics(r.user, days=days)
    recent_sums = [
        {
            'id': s.id,
            'period_type': s.period_type,
            'period_start': s.period_start.isoformat(),
            'period_end': s.period_end.isoformat(),
            'summary_text': s.summary_text,
            'recommendations': s.recommendations,
        }
        for s in ProductivitySummary.objects.filter(user=r.user).order_by('-created_at')[:6]
    ]
    return Response({'metrics': metrics, 'summaries': recent_sums})
