import datetime
import json
import os
import re
from typing import Any
from zoneinfo import ZoneInfo

from django.utils import timezone

from apps.assistant.models import (
    DailyActivity,
    GoalMilestone,
    RoutineTask,
    UserGoal,
    UserHabit,
    UserMemory,
    UserRoutine,
)


def user_local_today(user) -> tuple[datetime.date, str]:
    tz_name = 'UTC'
    try:
        tz_name = getattr(getattr(user, 'profile', None), 'timezone', '') or 'UTC'
        if tz_name == 'UTC':
            from apps.accounts.models import LoginLocation
            ll = LoginLocation.objects.filter(user=user, consent_status='granted').exclude(timezone='').order_by('-captured_at').first()
            if ll and ll.timezone:
                tz_name = ll.timezone
    except Exception:
        tz_name = 'UTC'
    try:
        now_local = timezone.now().astimezone(ZoneInfo(tz_name))
        return now_local.date(), tz_name
    except Exception:
        return timezone.now().date(), 'UTC'


def task_has_conflict(
    user,
    task_date: datetime.date,
    start_time: datetime.time | None,
    end_time: datetime.time | None,
    *,
    exclude_task_id: int | None = None,
) -> list[dict[str, Any]]:
    if not start_time or not end_time or start_time >= end_time:
        return []
    qs = RoutineTask.objects.filter(
        user=user,
        task_date=task_date,
    ).exclude(status='skipped')
    if exclude_task_id:
        qs = qs.exclude(pk=exclude_task_id)
    conflicts = []
    for t in qs:
        if t.start_time and t.end_time:
            if max(start_time, t.start_time) < min(end_time, t.end_time):
                conflicts.append({
                    'id': t.id,
                    'title': t.title,
                    'start_time': t.start_time.strftime('%H:%M'),
                    'end_time': t.end_time.strftime('%H:%M'),
                })
    return conflicts


def _parse_hhmm(val: str | None) -> datetime.time | None:
    if not val:
        return None
    m = re.match(r'^\s*(\d{1,2}):(\d{2})', str(val))
    if not m:
        return None
    hh, mm = int(m.group(1)), int(m.group(2))
    if 0 <= hh <= 23 and 0 <= mm <= 59:
        return datetime.time(hh, mm)
    return None


def generate_routine_plan(
    user,
    *,
    target_date: datetime.date | None = None,
    scope: str = 'daily',
    focus_note: str = '',
    auto_approve: bool = False,
) -> dict[str, Any]:
    """
    Generates a realistic, conflict-free daily or weekly routine using authorized user memories,
    active goals, active habits, existing pending tasks, and recent activity history in the user's local timezone.
    Generated routines are saved as 'draft' (user_approved=auto_approve) unless explicitly approved.
    """
    today_local, tz_name = user_local_today(user)
    start_date = target_date or today_local

    goals = list(UserGoal.objects.filter(user=user, status='active').order_by('-priority', 'deadline')[:6])
    habits = list(UserHabit.objects.filter(user=user, status='active')[:6])
    mems = list(UserMemory.objects.filter(user=user, is_active=True, category__in=('schedule', 'goal', 'habit', 'preference')).order_by('-updated_at')[:8])
    existing_tasks = list(RoutineTask.objects.filter(user=user, task_date=start_date).exclude(status='skipped')[:15])
    recent_acts = list(DailyActivity.objects.filter(user=user).order_by('-activity_date')[:8])

    days_to_plan = 7 if scope == 'weekly' else 1
    ai_blocks = _call_gemini_routine_generator(
        start_date=start_date,
        tz_name=tz_name,
        days_to_plan=days_to_plan,
        goals=goals,
        habits=habits,
        memories=mems,
        existing_tasks=existing_tasks,
        recent_acts=recent_acts,
        focus_note=focus_note,
    )

    # Create UserRoutine container
    routine_title = (
        f"Weekly Plan · {start_date.strftime('%b %d')}–{(start_date + datetime.timedelta(days=6)).strftime('%b %d')}"
        if scope == 'weekly'
        else f"Daily Routine · {start_date.strftime('%a, %b %d')}"
    )
    routine = UserRoutine.objects.create(
        user=user,
        routine_date=start_date,
        scope=scope,
        title=routine_title,
        timezone_name=tz_name,
        status='approved' if auto_approve else 'draft',
        ai_generated=True,
        notes=focus_note[:400],
    )

    created_tasks: list[RoutineTask] = []
    goal_map = {g.title.lower(): g for g in goals}
    habit_map = {h.title.lower(): h for h in habits}

    if not ai_blocks:
        # Grounded structured fallback built directly from user's own real goals, habits, and focus note
        ai_blocks = []
        for day_off in range(days_to_plan):
            d_str = (start_date + datetime.timedelta(days=day_off)).isoformat()
            cursor_min = 9 * 60
            for idx, h in enumerate(habits[:2]):
                st = datetime.time(cursor_min // 60, cursor_min % 60)
                end_min = cursor_min + 30
                et = datetime.time(end_min // 60, end_min % 60)
                ai_blocks.append({
                    'date': d_str, 'title': h.title, 'category': 'habit', 'priority': 'medium',
                    'start_time': st.strftime('%H:%M'), 'end_time': et.strftime('%H:%M'),
                    'estimated_minutes': 30, 'is_break': False, 'habit_title': h.title,
                })
                cursor_min = end_min + 15
            for g in goals[:2]:
                start_min = min(21 * 60, cursor_min)
                end_min = min(22 * 60, start_min + 60)
                st = datetime.time(start_min // 60, start_min % 60)
                et = datetime.time(end_min // 60, end_min % 60)
                ai_blocks.append({
                    'date': d_str, 'title': f'Deep work: {g.title}', 'category': g.category or 'work',
                    'priority': g.priority or 'high', 'start_time': st.strftime('%H:%M'), 'end_time': et.strftime('%H:%M'),
                    'estimated_minutes': max(15, end_min - start_min), 'is_break': False, 'goal_title': g.title,
                })
                break_end = min(22 * 60 + 15, end_min + 15)
                if break_end > end_min:
                    ai_blocks.append({
                        'date': d_str, 'title': 'Short recharge break', 'category': 'break', 'priority': 'low',
                        'start_time': datetime.time(end_min // 60, end_min % 60).strftime('%H:%M'),
                        'end_time': datetime.time(break_end // 60, break_end % 60).strftime('%H:%M'),
                        'estimated_minutes': break_end - end_min, 'is_break': True,
                    })
                cursor_min = break_end
            if not habits and not goals:
                ai_blocks.append({
                    'date': d_str,
                    'title': focus_note[:100] if focus_note else 'Focused work & priority review',
                    'category': 'work', 'priority': 'high',
                    'start_time': '09:30', 'end_time': '11:00', 'estimated_minutes': 90, 'is_break': False,
                })

    for idx, blk in enumerate(ai_blocks[:28]):
        try:
            t_date = datetime.date.fromisoformat(str(blk.get('date') or start_date.isoformat())[:10])
        except Exception:
            t_date = start_date
        st = _parse_hhmm(blk.get('start_time'))
        et = _parse_hhmm(blk.get('end_time'))
        if st and et and task_has_conflict(user, t_date, st, et):
            # Shift forward by 30 min until clear up to 21:30
            dt_st = datetime.datetime.combine(t_date, st)
            dur = max(15, int(blk.get('estimated_minutes') or 30))
            for _ in range(10):
                dt_st += datetime.timedelta(minutes=30)
                cand_st = dt_st.time()
                cand_et = (dt_st + datetime.timedelta(minutes=dur)).time()
                if cand_st < cand_et and not task_has_conflict(user, t_date, cand_st, cand_et):
                    st, et = cand_st, cand_et
                    break

        g_ref = goal_map.get(str(blk.get('goal_title') or '').strip().lower())
        h_ref = habit_map.get(str(blk.get('habit_title') or '').strip().lower())
        rt = RoutineTask.objects.create(
            user=user,
            routine=routine,
            goal=g_ref,
            habit=h_ref,
            title=str(blk.get('title') or 'Focus Block')[:180],
            description=str(blk.get('description') or '')[:400],
            category=str(blk.get('category') or 'work')[:32],
            priority=str(blk.get('priority') or 'medium') if blk.get('priority') in ('low', 'medium', 'high', 'urgent') else 'medium',
            task_date=t_date,
            start_time=st,
            end_time=et,
            estimated_minutes=max(5, min(360, int(blk.get('estimated_minutes') or 30))),
            is_break=bool(blk.get('is_break', False)),
            status='approved' if auto_approve else 'pending',
            user_approved=bool(auto_approve),
            order_index=idx,
        )
        created_tasks.append(rt)

    return {
        'routine': serialize_routine(routine),
        'tasks': [serialize_task(t) for t in created_tasks],
        'timezone': tz_name,
    }


def _call_gemini_routine_generator(
    *,
    start_date: datetime.date,
    tz_name: str,
    days_to_plan: int,
    goals: list[UserGoal],
    habits: list[UserHabit],
    memories: list[UserMemory],
    existing_tasks: list[RoutineTask],
    recent_acts: list[DailyActivity],
    focus_note: str,
) -> list[dict[str, Any]]:
    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if not gem_key or os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() != 'true':
        return []
    prompt = (
        f"Create a realistic, non-overlapping schedule starting {start_date.isoformat()} for {days_to_plan} day(s) in timezone {tz_name}.\n"
        f"Focus note: {focus_note or 'Balanced productivity with short breaks'}\n"
        f"User goals: {[{'title': g.title, 'priority': g.priority, 'deadline': str(g.deadline or '')} for g in goals]}\n"
        f"Active habits: {[{'title': h.title, 'reminder_time': h.reminder_time} for h in habits]}\n"
        f"Relevant user schedule memories: {[m.content for m in memories]}\n"
        f"Existing locked tasks on {start_date}: {[{'title': t.title, 'start': str(t.start_time or ''), 'end': str(t.end_time or '')} for t in existing_tasks]}\n"
        "Include breaks, realistic durations (15-90m), and match exact goal_title/habit_title when linked.\n"
        "Return STRICT JSON array ONLY:\n"
        '[{"date":"YYYY-MM-DD","title":"Task","category":"work|study|fitness|habit|break|personal","priority":"high|medium|low","start_time":"HH:MM","end_time":"HH:MM","estimated_minutes":45,"is_break":false,"goal_title":"","habit_title":""}]'
    )
    try:
        from google import genai
        from google.genai import types
        client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=9000))
        for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
            try:
                resp = client.models.generate_content(
                    model=mid,
                    contents=prompt,
                    config=types.GenerateContentConfig(temperature=0.25, max_output_tokens=1100),
                )
                raw = str(getattr(resp, 'text', '') or '').strip()
                raw = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', raw)
                m = re.search(r'\[[\s\S]*\]', raw)
                if m:
                    arr = json.loads(m.group(0))
                    if isinstance(arr, list) and arr:
                        return arr
            except Exception:
                continue
    except Exception:
        pass
    return []


def break_goal_into_tasks(goal: UserGoal, user) -> dict[str, Any]:
    """Uses Gemini (or grounded template fallback) to create actionable milestones & tasks linked to a UserGoal."""
    today_local, _ = user_local_today(user)
    items: list[dict[str, Any]] = []
    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true':
        prompt = (
            f"Break this personal goal into 3-5 realistic actionable milestones & tasks.\n"
            f"Goal: {goal.title} ({goal.category})\nDetails: {goal.description}\nTarget: {goal.target_value} {goal.unit}\nDeadline: {goal.deadline or 'flexible'}\n"
            'Return STRICT JSON ONLY: [{"title":"Step 1","estimated_minutes":45,"priority":"high|medium"}]'
        )
        try:
            from google import genai
            from google.genai import types
            client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=7000))
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    resp = client.models.generate_content(model=mid, contents=prompt, config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=450))
                    raw = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', str(getattr(resp, 'text', '') or '').strip())
                    m = re.search(r'\[[\s\S]*\]', raw)
                    if m:
                        parsed = json.loads(m.group(0))
                        if isinstance(parsed, list):
                            items = parsed[:5]
                            break
                except Exception:
                    continue
        except Exception:
            pass

    if not items:
        items = [
            {'title': f'Define scope & starter checklist for {goal.title[:80]}', 'estimated_minutes': 30, 'priority': 'high'},
            {'title': f'Core practice session · {goal.title[:80]}', 'estimated_minutes': 45, 'priority': 'medium'},
            {'title': f'Review progress & next milestone for {goal.title[:80]}', 'estimated_minutes': 25, 'priority': 'medium'},
        ]

    created_milestones = []
    created_tasks = []
    base_idx = GoalMilestone.objects.filter(goal=goal).count()
    for idx, it in enumerate(items):
        title = str(it.get('title') or '').strip()[:180]
        if not title:
            continue
        ms = GoalMilestone.objects.create(goal=goal, title=title, order_index=base_idx + idx)
        rt = RoutineTask.objects.create(
            user=user,
            goal=goal,
            title=title,
            category=goal.category[:32] or 'goal',
            priority=str(it.get('priority') or 'medium') if it.get('priority') in ('low', 'medium', 'high', 'urgent') else 'medium',
            task_date=today_local + datetime.timedelta(days=idx),
            estimated_minutes=max(15, min(180, int(it.get('estimated_minutes') or 45))),
            status='pending',
            user_approved=False,
        )
        created_milestones.append({'id': ms.id, 'title': ms.title, 'is_completed': ms.is_completed})
        created_tasks.append(serialize_task(rt))
    return {'milestones': created_milestones, 'tasks': created_tasks}


def serialize_routine(r: UserRoutine) -> dict[str, Any]:
    return {
        'id': r.id,
        'uuid': str(r.uuid),
        'routine_date': r.routine_date.isoformat(),
        'scope': r.scope,
        'title': r.title,
        'timezone_name': r.timezone_name,
        'status': r.status,
        'ai_generated': r.ai_generated,
        'notes': r.notes,
        'created_at': r.created_at.isoformat() if r.created_at else None,
    }


def serialize_task(t: RoutineTask) -> dict[str, Any]:
    return {
        'id': t.id,
        'uuid': str(t.uuid),
        'routine_id': t.routine_id,
        'goal_id': t.goal_id,
        'habit_id': t.habit_id,
        'title': t.title,
        'description': t.description,
        'category': t.category,
        'priority': t.priority,
        'task_date': t.task_date.isoformat() if t.task_date else None,
        'start_time': t.start_time.strftime('%H:%M') if t.start_time else '',
        'end_time': t.end_time.strftime('%H:%M') if t.end_time else '',
        'estimated_minutes': t.estimated_minutes,
        'actual_minutes': t.actual_minutes,
        'recurrence': t.recurrence,
        'is_break': t.is_break,
        'status': t.status,
        'user_approved': t.user_approved,
        'order_index': t.order_index,
        'completed_at': t.completed_at.isoformat() if t.completed_at else None,
    }
