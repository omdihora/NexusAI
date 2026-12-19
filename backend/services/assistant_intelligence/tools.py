import datetime
import os
import re
from typing import Any

from django.utils import timezone

from apps.assistant.models import (
    ConversationSummary,
    DailyActivity,
    HabitLog,
    JournalEntry,
    Reminder,
    RoutineTask,
    UserGoal,
    UserHabit,
    UserMemory,
)
from services.email_service import resend_configured
from .analytics import (
    build_productivity_metrics,
    generate_journal_draft,
    recalculate_goal_progress,
    recalculate_habit_streaks,
)
from .memory import (
    PERSONALITY_PRESETS,
    delete_user_memory,
    get_or_create_assistant_profile,
    get_or_create_consent,
    get_structured_profile_facts,
    retrieve_relevant_memories,
    upsert_user_memory,
    wipe_all_user_memories,
)
from .planner import generate_routine_plan, serialize_task, user_local_today
from .scheduler import parse_natural_reminder


def build_assistant_persona_prompt(user, query_text: str, conversation=None) -> tuple[str, list[dict[str, Any]]]:
    """
    Constructs personalized system instructions + selectively retrieved user memories +
    active schedule/goal context for ANY NexusAI AI model or agent.
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return '', []

    prof = get_or_create_assistant_profile(user)
    consent = get_or_create_consent(user)
    today_local, tz_name = user_local_today(user)
    preset_meta = PERSONALITY_PRESETS.get(prof.personality_preset, PERSONALITY_PRESETS['friendly'])

    lines = [
        f"PERSONALIZED ASSISTANT IDENTITY:\n"
        f"- Your assigned assistant name for this user is **{prof.assistant_name or 'NexusAI'}**. "
        f"Always honor this identity across conversations and models unless the user changes it.\n"
        f"- Personality preset: {preset_meta['label']} | Communication style: {prof.communication_style or preset_meta['communication_style']} | Tone: {prof.tone or preset_meta['tone']}.\n"
        f"- Response length preference: {prof.response_length}. User local date/time context: {today_local.isoformat()} ({tz_name}).",
    ]
    if prof.greeting_style:
        lines.append(f"- Preferred greeting style: {prof.greeting_style}")
    if prof.custom_instructions:
        lines.append(f"- Custom personality instructions: {prof.custom_instructions[:600]}")

    is_temp = bool(conversation is not None and getattr(conversation, 'is_temporary', False))
    memories: list[dict[str, Any]] = []
    if consent.memory_enabled and not is_temp:
        pf = get_structured_profile_facts(user, today_local=today_local)
        if pf:
            pf_lines = []
            if pf.get('full_name'):
                pf_lines.append(f"- Full Name: {pf['full_name']}")
            if pf.get('date_of_birth'):
                pf_lines.append(f"- Date of Birth: {pf['date_of_birth']}")
            if pf.get('calculated_age') is not None:
                pf_lines.append(f"- Current Age (dynamically computed from DOB as of {today_local.isoformat()}): {pf['calculated_age']} years old")
            elif pf.get('reported_age') is not None:
                pf_lines.append(f"- Reported Age: {pf['reported_age']} years old")
            if pf.get('occupation'):
                pf_lines.append(f"- Occupation: {pf['occupation']}")
            if pf.get('education'):
                pf_lines.append(f"- Education: {pf['education']}")
            if pf.get('city_location'):
                pf_lines.append(f"- Saved Home City: {pf['city_location']}")
            if pf.get('working_hours'):
                pf_lines.append(f"- Working Hours: {pf['working_hours']}")
            if pf.get('conflicts'):
                for cf in pf['conflicts']:
                    pf_lines.append(f"- [PENDING CLARIFICATION on {cf['memory_key']}]: {cf['note']}")
            if pf_lines:
                lines.append(
                    "VERIFIED STRUCTURED USER PROFILE (Authoritative SQL facts — answer exact recall questions directly from this block):\n"
                    + '\n'.join(pf_lines)
                )

        memories = retrieve_relevant_memories(user, query_text, top_k=10)
        if memories:
            mem_lines = [f"- [{m['category']}/{m.get('memory_type', 'semantic')}] {m['content']} (confidence {m['confidence']})" for m in memories]
            lines.append(
                "USER LONG-TERM MEMORIES (Authenticated Private Context — use naturally, never fabricate):\n"
                + '\n'.join(mem_lines)
            )

        # Recent cross-chat summaries (max 3 short ones for lightweight token budget)
        recent_sums = list(
            ConversationSummary.objects.filter(user=user).order_by('-updated_at').values_list('summary_text', flat=True)[:3]
        )
        if recent_sums:
            lines.append("RECENT SESSION SUMMARIES:\n" + '\n'.join(f"- {s[:280]}" for s in recent_sums))
    elif is_temp:
        lines.append("TEMPORARY CHAT MODE: Do not save or reference personal memories for this temporary session.")

    return '\n'.join(lines), memories


def execute_natural_language_assistant_tools(
    user,
    text: str,
    *,
    conversation=None,
    confirmed_bulk: bool = False,
) -> dict[str, Any]:
    """
    Detects natural-language Life Assistant commands & life-context queries across any language/model,
    executes real database reads/writes against Supabase/Django models, and returns verified results
    plus `assistant_actions` badges for the UI.
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return {'actions': [], 'tool_context': '', 'requires_confirmation': False}

    raw = ' '.join(str(text or '').split()).strip()
    low = raw.lower()
    today_local, tz_name = user_local_today(user)
    actions: list[dict[str, Any]] = []
    ctx_blocks: list[str] = []
    requires_conf = False
    conf_action = ''

    # 1. Assistant rename ("your name is Jarvis", "change your name to Nova")
    m_rename = re.search(
        r'(?:\b(?:your\s+name\s+is|call\s+yourself|change\s+your\s+name\s+to|rename\s+(?:yourself|assistant)\s+to|from\s+now\s+on\s+you\s+are)\s+|(?:तुम्हारा\s+नाम|તમારું\s+નામ)\s+)([^\n.,!?]{2,32})',
        raw,
        re.I,
    )
    if m_rename:
        new_name = re.split(r'\s+(?:and|please|from\s+now|because)\b', m_rename.group(1).strip(' .!?,'), maxsplit=1, flags=re.I)[0].strip(' .!?,')
        mem_res = upsert_user_memory(
            user,
            f"The user assigned the assistant's name as {new_name}.",
            category='assistant_name',
            memory_key='assistant_name',
            confidence=0.99,
            source_type='explicit',
            source_conversation=conversation,
        ) if new_name else {'saved': False}
        if new_name and mem_res.get('saved'):
            actions.append({'tool': 'update_memory', 'label': f'Assistant named "{new_name}"', 'path': '/app/assistant?tab=personality'})
            ctx_blocks.append(f"[VERIFIED DB UPDATE] Assistant name updated and saved across all conversations as '{new_name}'.")
        elif new_name:
            # Update AssistantProfile directly even if long-term memory toggle is off
            prof = get_or_create_assistant_profile(user)
            prof.assistant_name = new_name[:64]
            prof.save(update_fields=['assistant_name', 'updated_at'])
            actions.append({'tool': 'update_personality', 'label': f'Assistant named "{new_name}"', 'path': '/app/assistant?tab=personality'})
            ctx_blocks.append(f"[VERIFIED DB UPDATE] Assistant profile name updated to '{new_name}'.")

    # 2. Wipe all memories ("delete all my memories") — ALWAYS requires explicit confirmation
    if re.search(r'\b(?:delete|clear|wipe|erase)\s+(?:all\s+)?(?:my\s+)?memor(?:y|ies)\b', low):
        if confirmed_bulk:
            w = wipe_all_user_memories(user)
            actions.append({'tool': 'wipe_all_memories', 'label': f"Deleted {w['deleted_memories']} memories", 'path': '/app/assistant?tab=memory'})
            ctx_blocks.append(f"[VERIFIED DB DELETE] Permanently deleted all {w['deleted_memories']} memories, {w['deleted_preferences']} preferences, and derived summaries.")
        else:
            requires_conf = True
            conf_action = 'wipe_all_memories'
            ctx_blocks.append(
                "[CONFIRMATION REQUIRED] The user requested deleting ALL saved memories. "
                "Do NOT claim deletion is done yet; ask them to click the Confirm Delete All Memories button shown below (or confirm explicitly) before permanently wiping memories."
            )

    # 3. Forget specific memory ("forget this / forget that ...")
    elif re.search(r'^\s*(?:please\s+)?forget\s+(?:this|that|about)?\s*(.+)$', raw, re.I) or re.search(r'\bforget\s+(?:my|that)\s+([a-z0-9\s]{3,80})', low):
        m_fg = re.search(r'\bforget\s+(?:this|that|about|my)?\s*[:,-]?\s*(.+)$', raw, re.I)
        target_q = (m_fg.group(1) if m_fg else raw).strip()
        del_res = delete_user_memory(user, target_q)
        actions.append({'tool': 'delete_memory', 'label': f"Forgot {del_res['deleted']} memory item(s)", 'path': '/app/assistant?tab=memory'})
        if del_res['deleted'] > 0:
            ctx_blocks.append(f"[VERIFIED DB DELETE] Removed {del_res['deleted']} matching memory record(s): {del_res['deleted_contents']}")
        else:
            ctx_blocks.append("[DB CHECK] No saved memory matched that topic; let the user know nothing matching was stored.")

    # 4. Explicit "remember this / remember that ..." (EN / HI / GU)
    elif (re.search(r'\bremember\s+(?:this|that|for\s+me)\b', low) or re.search(r'(?:याद\s+रखो|યાદ\s+રાખો)', raw)) and not re.search(r'\bwhat\s+do\s+you\s+remember\b', low):
        m_rem = re.search(r'(?:\bremember\s+(?:this|that|for\s+me)?|याद\s+रखो|યાદ\s+રાખો)\s*[:,-]?\s*(.+)$', raw, re.I)
        to_save = (m_rem.group(1) if m_rem else raw).strip()
        save_res = upsert_user_memory(user, to_save, category='general', source_type='explicit', source_conversation=conversation)
        if save_res.get('saved'):
            actions.append({'tool': 'save_memory', 'label': 'Memory saved', 'path': '/app/assistant?tab=memory'})
            ctx_blocks.append(f"[VERIFIED DB SAVE] Saved long-term memory ({save_res['action']}): \"{save_res['memory']['content']}\"")
        else:
            ctx_blocks.append(f"[MEMORY NOT SAVED] Reason: {save_res.get('message') or save_res.get('reason')}")

    # 5. Recall ("what do you remember / know about me?", "what is my name/age/birthday?", "what did I tell you yesterday?")
    if re.search(
        r'\b(?:what\s+do\s+you\s+(?:remember|know)\s+about\s+me|show\s+(?:all\s+)?my\s+memor(?:y|ies)|'
        r'do\s+you\s+remember\s+my\s+(?:birthday|dob|date\s+of\s+birth|name|age)|'
        r'what\s+is\s+my\s+(?:name|age|birthday|dob|date\s+of\s+birth|working\s+hours)|'
        r'what\s+did\s+i\s+tell\s+you\s+(?:yesterday|before|earlier))\b',
        low,
    ):
        pf = get_structured_profile_facts(user, today_local=today_local)
        all_mems = list(UserMemory.objects.filter(user=user, is_active=True).order_by('-importance', '-updated_at')[:30])
        if pf or all_mems:
            pf_summary = []
            if pf.get('full_name'):
                pf_summary.append(f"Full Name: {pf['full_name']}")
            if pf.get('date_of_birth'):
                pf_summary.append(f"Date of Birth: {pf['date_of_birth']}")
            if pf.get('current_age') is not None:
                lbl = 'Calculated Current Age' if pf.get('calculated_age') is not None else 'Reported Age'
                pf_summary.append(f"{lbl}: {pf['current_age']}")
            if pf.get('working_hours'):
                pf_summary.append(f"Working Hours: {pf['working_hours']}")
            if pf.get('occupation'):
                pf_summary.append(f"Occupation: {pf['occupation']}")
            if pf.get('education'):
                pf_summary.append(f"Education: {pf['education']}")
            if pf.get('city_location'):
                pf_summary.append(f"City: {pf['city_location']}")
            block = "[VERIFIED STORED USER PROFILE & MEMORIES]:\n"
            if pf_summary:
                block += 'Profile: ' + ' | '.join(pf_summary) + '\n'
            if all_mems:
                block += '\n'.join(f"- [{m.category}/{m.memory_type}] {m.content} (updated {m.updated_at.strftime('%Y-%m-%d')})" for m in all_mems)
            if 'yesterday' in low:
                yday = today_local - datetime.timedelta(days=1)
                from core.models import Message as CoreMsg
                y_msgs = list(
                    CoreMsg.objects.filter(
                        conversation__user=user,
                        conversation__is_temporary=False,
                        role='user',
                        created__date=yday,
                    ).order_by('created').values_list('content', flat=True)[:10]
                )
                if y_msgs:
                    block += f"\n\n[MESSAGES USER SENT YESTERDAY ({yday.isoformat()})]:\n" + '\n'.join(f"- {xm[:220]}" for xm in y_msgs)
            ctx_blocks.append(block)
        else:
            ctx_blocks.append("[VERIFIED STORED USER MEMORIES]: No memories are currently saved for this account.")
        actions.append({'tool': 'retrieve_memory', 'label': f'{len(all_mems)} memories loaded', 'path': '/app/assistant?tab=memory'})

    # 5b. Direct working hours update ("update my working hours to ...")
    m_wh_u = re.search(r'\b(?:update|change|set)\s+my\s+working\s+hours\s+(?:to\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?\s*(?:to|-|–)\s*[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)', raw, re.I)
    if m_wh_u:
        wh_val = ' '.join(m_wh_u.group(1).split()).strip(' .,!?')
        wr = upsert_user_memory(
            user,
            f"The user's working hours are {wh_val}.",
            category='schedule',
            memory_key='working_hours',
            memory_type='routine',
            structured_value={'working_hours': wh_val},
            source_type='corrected',
            source_conversation=conversation,
            is_explicit_correction=True,
        )
        if wr.get('saved'):
            actions.append({'tool': 'update_memory', 'label': f'Working hours: {wh_val}', 'path': '/app/assistant?tab=memory'})
            ctx_blocks.append(f"[VERIFIED DB UPDATE] Working hours updated and saved as '{wh_val}'.")

    # 5c. Natural workout completion check-in ("I finished my workout" / "completed my workout")
    if re.search(r'\b(?:i\s+)?(?:finished|completed|done\s+with)\s+(?:my\s+)?(?:workout|gym|exercise|run)\b', low):
        DailyActivity.objects.create(
            user=user,
            title='Completed workout',
            category='exercising',
            activity_date=today_local,
            duration_minutes=45,
            source_type='user_reported',
        )
        hb_w = UserHabit.objects.filter(user=user, status='active').filter(title__iregex=r'workout|gym|exercise|run|fitness').first()
        if hb_w:
            HabitLog.objects.update_or_create(habit=hb_w, log_date=today_local, defaults={'user': user, 'completed': True, 'source': 'chat_confirmed'})
            recalculate_habit_streaks(hb_w, ref_date=today_local)
            actions.append({'tool': 'complete_habit', 'label': f'{hb_w.title[:22]} ({hb_w.current_streak}d streak)', 'path': '/app/assistant?tab=habits'})
            ctx_blocks.append(f"[VERIFIED ACTIVITY + HABIT LOGGED] Workout logged for {today_local.isoformat()} and habit '{hb_w.title}' checked in (streak: {hb_w.current_streak}d).")
        else:
            actions.append({'tool': 'log_activity', 'label': 'Workout logged', 'path': '/app/assistant?tab=productivity'})
            ctx_blocks.append(f"[VERIFIED ACTIVITY LOGGED] Workout recorded for {today_local.isoformat()}.")

    # 6. Natural-language Reminder creation or cancellation
    if re.search(r'\b(?:cancel|delete|remove)\s+(?:my\s+)?reminder\b', low):
        m_c = re.search(r'\breminder\s+(?:for|about)?\s*(.+)$', raw, re.I)
        q_c = (m_c.group(1) if m_c else '').strip()
        qs = Reminder.objects.filter(user=user, status='scheduled')
        if q_c:
            qs = qs.filter(title__icontains=q_c[:60])
        cnt = qs.update(status='cancelled')
        actions.append({'tool': 'cancel_reminder', 'label': f'Cancelled {cnt} reminder(s)', 'path': '/app/assistant?tab=reminders'})
        ctx_blocks.append(f"[VERIFIED DB UPDATE] Cancelled {cnt} matching scheduled reminder(s).")
    elif re.search(r'\bremind\s+me\b|\bset\s+(?:a\s+)?reminder\b', low):
        parsed = parse_natural_reminder(raw, user)
        rem = Reminder.objects.create(
            user=user,
            title=parsed['title'],
            message=raw[:300],
            category='recurring' if parsed['recurrence'] != 'none' else 'one_time',
            remind_at=parsed['remind_at'],
            timezone_name=parsed['timezone_name'],
            recurrence=parsed['recurrence'],
            channels=['in_app', 'email', 'browser'],
            status='scheduled',
        )
        cron_configured = bool(os.getenv('CRON_SECRET', '').strip())
        email_ready = resend_configured()
        actions.append({'tool': 'create_reminder', 'label': f"Reminder: {rem.title[:28]}", 'path': '/app/assistant?tab=reminders'})
        ctx_blocks.append(
            f"[VERIFIED REMINDER RECORD CREATED] id={rem.id}, title='{rem.title}', local_time='{parsed['local_display']}', "
            f"recurrence='{rem.recurrence}', email_channel={'configured' if email_ready else 'not_configured'}, "
            f"background_cron={'external_cron_ready' if cron_configured else 'database_persisted_inapp_due_dispatch'}. "
            "Inform the user cleanly of the exact scheduled time and channels without overclaiming unavailable delivery infrastructure."
        )

    # 7. Routine generation ("plan my day", "make my routine for tomorrow", "create a weekly study plan")
    if re.search(r'\b(?:plan\s+my\s+day|make\s+my\s+routine|create\s+(?:a\s+)?(?:daily|weekly)\s+(?:study\s+)?(?:plan|routine)|schedule\s+for\s+tomorrow)\b', low):
        t_date = today_local + datetime.timedelta(days=1) if 'tomorrow' in low else today_local
        scope = 'weekly' if 'weekly' in low or 'week' in low else 'daily'
        plan = generate_routine_plan(user, target_date=t_date, scope=scope, focus_note=raw, auto_approve=False)
        actions.append({'tool': 'generate_routine', 'label': f"Drafted {len(plan['tasks'])} routine blocks", 'path': '/app/assistant?tab=planner'})
        ctx_blocks.append(
            f"[VERIFIED ROUTINE DRAFT SAVED] Routine '{plan['routine']['title']}' ({plan['timezone']}) saved with {len(plan['tasks'])} task blocks pending user approval:\n"
            + '\n'.join(f"- {t['start_time']}–{t['end_time'] or ''} {t['title']} ({t['priority']})" for t in plan['tasks'][:10])
        )

    # 8. Task creation / completion ("add task ...", "complete task ...")
    if re.search(r'\b(?:add|create)\s+(?:a\s+)?task\b', low):
        m_t = re.search(r'\btask\s*[:,-]?\s*(.+)$', raw, re.I)
        t_raw = (m_t.group(1) if m_t else raw).strip()
        t_date = today_local + datetime.timedelta(days=1) if re.search(r'\btomorrow\b', low) else today_local
        t_title = re.sub(r'\s*\b(?:for\s+)?(?:tomorrow|today)\b\s*', ' ', t_raw, flags=re.I)
        t_title = ' '.join(t_title.split()).strip(' .,:;-')[:180] or t_raw[:180]
        rt = RoutineTask.objects.create(user=user, title=t_title, task_date=t_date, status='approved', user_approved=True)
        actions.append({'tool': 'create_task', 'label': f'Task: {rt.title[:26]}', 'path': '/app/assistant?tab=planner'})
        ctx_blocks.append(f"[VERIFIED TASK CREATED] '{rt.title}' scheduled on {rt.task_date.isoformat()} ({tz_name}).")
    elif re.search(r'\b(?:complete|finish|mark\s+done)\s+task\b', low):
        m_ct = re.search(r'\btask\s+(.+)$', raw, re.I)
        t_q = (m_ct.group(1) if m_ct else '').strip()
        cand = RoutineTask.objects.filter(user=user).exclude(status='completed').filter(title__icontains=t_q[:60]).first() if t_q else None
        if cand:
            cand.status = 'completed'
            cand.completed_at = timezone.now()
            cand.save(update_fields=['status', 'completed_at', 'updated_at'])
            if not DailyActivity.objects.filter(user=user, task=cand).exists():
                DailyActivity.objects.create(
                    user=user,
                    goal=cand.goal,
                    task=cand,
                    title=cand.title,
                    category=cand.category[:32] or 'working',
                    activity_date=cand.task_date,
                    duration_minutes=cand.actual_minutes or cand.estimated_minutes or 30,
                    source_type='task_completed',
                )
            if cand.goal_id:
                recalculate_goal_progress(cand.goal)
            actions.append({'tool': 'complete_task', 'label': f'Completed: {cand.title[:24]}', 'path': '/app/assistant?tab=planner'})
            ctx_blocks.append(f"[VERIFIED TASK COMPLETED] Marked '{cand.title}' completed and logged activity.")

    # 9. Habit creation / check-in ("create habit ...", "completed my X habit" / "log habit ...")
    if re.search(r'\b(?:create|add|start)\s+(?:a\s+)?habit\b', low):
        m_h = re.search(r'\bhabit\s*[:,-]?\s*(.+)$', raw, re.I)
        h_title = (m_h.group(1) if m_h else raw).strip()[:160]
        hb = UserHabit.objects.create(user=user, title=h_title, frequency='weekly' if 'weekly' in low else 'daily')
        actions.append({'tool': 'create_habit', 'label': f'Habit: {hb.title[:24]}', 'path': '/app/assistant?tab=habits'})
        ctx_blocks.append(f"[VERIFIED HABIT CREATED] '{hb.title}' ({hb.frequency}) saved to Habit Tracker.")
    elif re.search(r'\b(?:check\s*in|complete(?:d)?|did|done)\s+(?:my\s+)?(.+?)\s+habit\b', low):
        m_hc = re.search(r'\b(?:check\s*in|complete(?:d)?|did|done)\s+(?:my\s+)?(.+?)\s+habit\b', raw, re.I)
        hq = (m_hc.group(1) if m_hc else '').strip()
        hb = UserHabit.objects.filter(user=user, status='active', title__icontains=hq[:50]).first() if hq else None
        if hb:
            HabitLog.objects.update_or_create(habit=hb, log_date=today_local, defaults={'user': user, 'completed': True, 'source': 'chat_confirmed'})
            recalculate_habit_streaks(hb, ref_date=today_local)
            actions.append({'tool': 'complete_habit', 'label': f'{hb.title[:22]} ({hb.current_streak}d streak)', 'path': '/app/assistant?tab=habits'})
            ctx_blocks.append(f"[VERIFIED HABIT LOGGED] Checked in '{hb.title}' for {today_local}. Current streak: {hb.current_streak} day(s).")

    # 10. Goal creation ("create goal ...")
    if re.search(r'\b(?:create|add|set)\s+(?:a\s+)?(?:new\s+)?goal\b', low):
        m_g = re.search(r'\bgoal\s*(?:to|for|:|-)?\s*(.+)$', raw, re.I)
        g_title = (m_g.group(1) if m_g else raw).strip()[:160]
        ug = UserGoal.objects.create(user=user, title=g_title)
        actions.append({'tool': 'create_goal', 'label': f'Goal: {ug.title[:26]}', 'path': '/app/assistant?tab=goals'})
        ctx_blocks.append(f"[VERIFIED GOAL CREATED] '{ug.title}' added to Goal Tracker.")

    # 11. Log daily activity ("log activity: ...")
    if re.search(r'\b(?:log|record)\s+(?:an?\s+)?activity\b', low):
        m_a = re.search(r'\bactivity\s*[:,-]?\s*(.+)$', raw, re.I)
        a_title = (m_a.group(1) if m_a else raw).strip()[:180]
        m_dur = re.search(r'(\d+(?:\.\d+)?)\s*(?:min|mins|minutes|hr|hrs|hour|hours)', low)
        mins = 30
        if m_dur:
            val = float(m_dur.group(1))
            mins = int(round(val * 60)) if m_dur.group(0).lower().endswith(('hr', 'hrs', 'hour', 'hours')) else int(round(val))
        DailyActivity.objects.create(
            user=user,
            title=a_title,
            category='studying' if 'study' in low else ('exercising' if any(w in low for w in ('run', 'gym', 'workout', 'exercise')) else 'working'),
            activity_date=today_local,
            duration_minutes=max(5, min(600, mins)),
            source_type='user_reported',
        )
        actions.append({'tool': 'log_activity', 'label': f'Logged ({mins}m)', 'path': '/app/assistant?tab=productivity'})
        ctx_blocks.append(f"[VERIFIED ACTIVITY LOGGED] Recorded '{a_title}' ({mins}m) for {today_local.isoformat()}.")

    # 12. Conversational journal ("write my journal for today", "summarize yesterday", "what did I accomplish this week?", "show my previous journal entries")
    if re.search(r'\b(?:write\s+my\s+journal|daily\s+journal|summarize\s+yesterday|what\s+did\s+i\s+accomplish\s+this\s+week|previous\s+journal)\b', low):
        if 'previous journal' in low or 'show' in low:
            entries = list(JournalEntry.objects.filter(user=user).order_by('-entry_date')[:5])
            ctx_blocks.append(
                "[VERIFIED SAVED JOURNAL ENTRIES]:\n"
                + ('\n'.join(f"- {e.entry_date}: {e.title} — {(e.content or e.ai_draft)[:220]}" for e in entries) if entries else 'No journal entries saved yet.')
            )
            actions.append({'tool': 'retrieve_journal', 'label': f'{len(entries)} journal entries', 'path': '/app/assistant?tab=journal'})
        else:
            p_type = 'weekly' if 'week' in low else 'daily'
            target_d = today_local - datetime.timedelta(days=1) if 'yesterday' in low else today_local
            draft = generate_journal_draft(user, entry_date=target_d, period_type=p_type)
            je, _ = JournalEntry.objects.update_or_create(
                user=user,
                entry_date=target_d,
                period_type=p_type,
                defaults={
                    'title': draft['title'][:180],
                    'ai_draft': draft['ai_draft'],
                    'is_ai_assisted': True,
                    'user_approved': False,
                },
            )
            actions.append({'tool': 'generate_journal', 'label': 'Journal draft ready', 'path': '/app/assistant?tab=journal'})
            ctx_blocks.append(
                f"[VERIFIED JOURNAL DRAFT SAVED FOR REVIEW] Date={target_d.isoformat()} | Content:\n{draft['ai_draft']}"
            )

    # 13. Live personal queries ("what should I do today?", "what did I do yesterday?", "how productive was I this week?", "what are my current goals?")
    if re.search(r'\bwhat\s+should\s+i\s+do\s+today\b|\bmy\s+(?:schedule|routine|tasks)\s+(?:today|for\s+today)\b', low):
        t_tasks = list(RoutineTask.objects.filter(user=user, task_date=today_local).exclude(status='skipped'))
        rems = list(Reminder.objects.filter(user=user, status='scheduled').order_by('remind_at')[:5])
        ctx_blocks.append(
            f"[VERIFIED SCHEDULE FOR {today_local.isoformat()} ({tz_name})]:\n"
            f"Tasks ({len(t_tasks)}): " + ('; '.join(f"{t.start_time.strftime('%H:%M') if t.start_time else 'Anytime'} {t.title} [{t.status}]" for t in t_tasks) or 'None scheduled yet.') + '\n'
            + f"Upcoming Reminders ({len(rems)}): " + ('; '.join(f"{r.title}" for r in rems) or 'None.')
        )
    if re.search(r'\bwhat\s+did\s+i\s+do\s+yesterday\b', low):
        yday = today_local - datetime.timedelta(days=1)
        y_acts = list(DailyActivity.objects.filter(user=user, activity_date=yday))
        y_done = list(RoutineTask.objects.filter(user=user, task_date=yday, status='completed'))
        ctx_blocks.append(
            f"[VERIFIED RECORDS FOR YESTERDAY {yday.isoformat()}]:\n"
            f"Completed Tasks ({len(y_done)}): " + ('; '.join(t.title for t in y_done) or 'None recorded.') + '\n'
            + f"Logged Activities ({len(y_acts)}): " + ('; '.join(f"{a.title} ({a.duration_minutes}m, {a.category})" for a in y_acts) or 'None recorded.')
        )
    if re.search(r'\bhow\s+productive\s+was\s+i\b|\bmy\s+productivity\b', low):
        metrics = build_productivity_metrics(user, days=30 if 'month' in low else 7)
        ctx_blocks.append(f"[VERIFIED PRODUCTIVITY REPORT]: {metrics}")
    if re.search(r'\bwhat\s+are\s+my\s+(?:current\s+)?goals\b|\bmy\s+goals\b', low):
        g_list = list(UserGoal.objects.filter(user=user, status__in=('active', 'paused')))
        ctx_blocks.append(
            f"[VERIFIED USER GOALS ({len(g_list)})]: "
            + ('; '.join(f"{g.title} ({g.progress_pct}% complete, status={g.status}, deadline={g.deadline or 'none'})" for g in g_list) or 'No goals recorded yet.')
        )

    return {
        'actions': actions,
        'tool_context': '\n\n'.join(ctx_blocks),
        'requires_confirmation': requires_conf,
        'confirmation_action': conf_action,
    }
