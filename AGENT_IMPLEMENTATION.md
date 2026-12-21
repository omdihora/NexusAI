# NexusAI voice workflows

Use **Talk now** and **Until I stop** for continuous direct commands. The greeting button starts in standby. Keep the tab visible. Stop listening releases the microphone. Cancel workflow discards a pending draft. After a refresh, open the assistant and explicitly resume the offered draft.

## Root cause and execution

The existing recognizer could deliver a final transcript, but the navigation router matched a single destination or a single write. It had no reference to mounted page controls, no checkpoint for missing information and no way to wait for a dependent form. A model response alone could not change those controls. Speaker enrollment is optional and independent of this path.

VoiceAssistant.jsx passes final results through the existing serialized queue. The workflow handler checks pending input and deterministic plans before the original single-command path. A page publishes its latest React state, typed setters and operations in a layout effect. Steps wait for the matching route, readiness and controlled values with a 12-second deadline. Failure stops subsequent steps. The command registry uses named controls and never runs a model-provided selector or code. Some UI-only operations acknowledge dispatch. A successful request does not guarantee the quality of generated content.

## Supported operations

| Module | Voice operations and controls |
|---|---|
| Interview Studio | Open setup, select category, question count, difficulty, language, duration and security mode. Correct choices, undo a step, start again, pause, resume, cancel, adopt form selections, remember or forget usual choices. Export an open report with confirmation. During an interview the existing dedicated controls handle repeat, pause, resume, skip and end. |
| Chat and workspace | Navigate, new chat, history search, first conversation, clear search, sidebar, response language, model selection, mode, draft, send with confirmation, regenerate, save response. |
| Settings | Inspect dark mode, select tabs, change font size and reduced motion, save profile with confirmation, change nickname, supported speech languages and slower playback. AI response language uses the existing browser preference. |
| Life Assistant | Open tabs, create task, habit, goal, reminder, memory and journal entry with confirmation. Complete a named task or habit, set numeric goal progress or generate a routine for review. Titles must match one returned item. |
| Research and Arena | Ask for missing topic, update topic, search mode and knowledge source, run research, add a source field, show result. Select two or three configured models, enter comparison prompt and run. |
| Knowledge Base and Agents | Search existing documents, toggle answer generation. Choose an available agent, set objective, toggle knowledge use, open builder and confirm a run. |
| Prompts and saved responses | Search, favorites, create, edit first eligible prompt, fill title and content, save, close or use first. Search saved responses, scroll to first and confirm removal. |
| Live | Create a session, set supported language, mute or unmute playback, stop playback and request microphone with confirmation. Live owns the input once enabled. |
| Admin | Open console for eligible users. Choose registered sections and filter users after separate admin verification. No account or policy mutations through the planner. |

## Example

Say “Hi Nova, open Interview Studio and start an AI/ML interview with five questions” using your configured name. Answer “Advanced, and change the questions to ten” and then choose the monitoring mode. Review the form, device selections and required consent before pressing **Check devices and start**. Strict consent stays manual. Device failure leaves the review available for retry. Recording and biometric checks require manual setup outside the workflow. The assistant announces a start only after the interview API supplies a first question in a spoken session.

## Trust and limits

The authenticated agent endpoints under /api/agent/ and /api/v1/agent/ provide interpret, plan, resolve-field, execute, workflows, cancellation and preferences. Only interview drafts are durable. A draft expires after 20 minutes. Expired drafts are cleared on subsequent access. The server validates ownership, allowed values, matching settings, review and monitored consent, then locks and consumes a draft when creating a session. It cannot attest to physical device state. An explicit preference save uses existing user preferences when memory is enabled and excludes security. No raw audio or transcript is added to workflow storage. Existing optional category history and browser speech-provider behavior still apply.

Unmatched requests may send text to Gemini 2.5 Flash-Lite when configured for free use, then OpenRouter free on provider API errors. The model may propose allowlisted navigation or prepare selected forms. Multi-step planning uses supported local phrasing. The model cannot grant consent, submit arbitrary forms or select admin controls. Voice matching grants no privilege.

Coverage is bounded. There is no automatic operation of arbitrary dialogs, security settings, files, uploads or every button. No simulated light theme, research depth, document collections or voice cloning. Active Live controls remain manual. Ambiguous names may need a more specific command. Other than interviews, interrupted workflows do not survive refresh. Multi-step writes are separate operations with no rollback. Check completed writes before repeating after a connection loss. A background, sleeping or closed browser cannot guarantee continuous listening.

## Release and verification

Use the existing Render services tracking main. The backend build runs manage.py migrate including accounts.0018_agent_workflows. The PostgreSQL owner must be able to create the table, enable row security and revoke direct client roles. Keep existing session, CSRF, frontend origin, provider settings and voice secrets. Build the frontend using npm ci and npm run build and publish dist with the existing SPA rewrite. No new paid service or key is needed.

Run node --test voice.test.js tests/commands.test.js tests/workflows.test.js in frontend. Run node tests/voice-browser.cjs twice with Chrome and playwright-core in the test environment, once normally and once with AGENT_TEST=1. VOICE_TEST_ORIGIN selects published assets. Both browser suites use mocked authentication, API data, recognition, devices and synthesis. Run python manage.py test apps.accounts.test_voice apps.accounts.test_agent apps.interviews.tests.test_security_proctoring in backend with an isolated test database.

Local release checks passed 10 Node tests, 18 Django tests on SQLite, both Chrome scenarios and the Vite production build with a chunk-size warning. Django tests include real test database writes, cross-user denial, expired and duplicate submission, preference persistence and mocked quota fallback. An isolated physical microphone check in Chrome detected a live audio stream with nonzero peak. Speech transcription, camera behavior, audible playback and live provider responses require device and account verification.

## Changed files

- backend/apps/accounts/models.py
- backend/apps/interviews/views.py
- backend/nexus/urls.py
- frontend/src/App.jsx
- frontend/src/VoiceAssistant.jsx
- frontend/src/features/interview/pages/InterviewReport.jsx
- frontend/src/features/interview/pages/InterviewSetup.jsx
- frontend/src/features/interview/pages/LiveInterview.jsx
- frontend/src/features/live/pages/NexusLive.jsx
- frontend/src/hooks/useVoiceActions.js
- frontend/src/pages/AdminPortal.jsx
- frontend/src/pages/AgentsWorkspace.jsx
- frontend/src/pages/AssistantWorkspace.jsx
- frontend/src/pages/ChatWorkspace.jsx
- frontend/src/pages/KnowledgeBase.jsx
- frontend/src/pages/ModelArena.jsx
- frontend/src/pages/PromptLibrary.jsx
- frontend/src/pages/ResearchWorkspace.jsx
- frontend/src/pages/SavedResponses.jsx
- frontend/src/pages/SettingsPage.jsx
- frontend/tests/voice-browser.cjs
- backend/apps/accounts/agent.py
- backend/apps/accounts/migrations/0018_agent_workflows.py
- backend/apps/accounts/test_agent.py
- frontend/src/features/voice-agent/commands.js
- frontend/src/features/voice-agent/interview.js
- frontend/src/features/voice-agent/registry.js
- frontend/src/features/voice-agent/useWorkflow.jsx
- frontend/tests/workflows.test.js
