# Step 13 — Chat history sidebar

## Context
"New conversation" works, but there is no way back to earlier conversations. They are all saved, and the API already lists them per user and returns their messages. `ChatPage` only ever shows the latest one or the one just created. This step adds a sidebar that lists the user's conversations and reopens any of them. The agent's memory is stored per conversation, so a reopened one continues with its context.

Two problems to fix along the way:
- The list endpoint stops at 20 conversations, so older ones would be unreachable.
- Each "New conversation" click saves an empty row, which would fill the sidebar with blanks.

## Behavior
- **Desktop (`md` and up):** a 280px sidebar left of the chat, with "New conversation" on top and the list below, grouped as Today / Yesterday / Previous 7 days / Older. The open conversation is highlighted.
- **Phones and tablets:** the same list in a left `Drawer`, opened by a "Conversations" button above the chat. It closes when you pick one.
- **URLs:** `/chat/<id>` opens a conversation, so refresh and Back work. `/chat/new` is a blank chat. `/chat` still goes to the latest conversation, or to `/chat/new` if there is none.
- **New conversation** saves nothing until the first message is sent.

Not included: renaming, deleting or searching conversations.

## Backend (`finco_ai/ai_chat`, no migration)
- `views.py`, `ConversationListCreateView.get_queryset`: exclude `title=""` (never used; the first message sets the title) and drop the `[:20]` limit. Rows are only id, title and dates.
- `tests.py`: give the conversation in `test_conversations_are_per_user` a title. Add a test that empty conversations are hidden, that more than 20 are returned, and that the newest activity comes first.

## Frontend (`frontend_finco_ai/src`)
- **`router.tsx`**: replace `chat` with one route, `chat/:conversationId?`. A single route keeps the page mounted when `new` becomes a real id.
- **`features/chat/ChatPage.tsx`**:
  - Replace the `selectedId` state with `useParams()`. With no param, wait for `useConversations()`, then `<Navigate replace>` to the latest or to `new`.
  - The first message in `new` creates the conversation, navigates to `/chat/<id>` with `replace`, then sends.
  - Show the typing indicator and errors only in the conversation they belong to (compare `mutation.variables.conversationId`). Sending stays disabled while any reply is pending, but switching is allowed.
  - Lay out as a row: sidebar, then the current chat column with `minWidth: 0`. Remove the old title/button row on desktop; on small screens it holds the "Conversations" button and the title.
  - Give `ChatInput` a `key` per conversation, so a draft never carries over to another one.
- **New `features/chat/components/ConversationList.tsx`**: the button and the grouped list, used by both the sidebar and the drawer. Items are `NavLink`s with one-line titles and `aria-current`. Includes loading, error with Retry, and empty states. Colors come from `brand.*` only, using existing contrast pairs (950 on 50/white, 900 on 200 for the active item).
- **New `features/chat/groupConversations.ts` and its test**: a pure function that groups by `updated_at` in local time.
- **`hooks/chat/useChat.ts`**, needed now that users can switch mid-reply:
  - `applyTurn` drops cached messages whose ids are in the turn before appending. Otherwise, reopening a conversation while its reply is pending would show the user's message twice.
  - It also cancels any in-flight fetch of those messages first, so an older response can't overwrite the reply.
  - `useSendMessage.onError` also invalidates `chatKeys.conversations`, because the server keeps the message and title when the model is down.

## Docs
Save this plan as `docs/13-chat-history.md` with the results, and update the Chat section, the routes and the API notes in `CLAUDE.md`.

## Results
- Backend: 136 tests pass. Frontend: lint, build and 94 Vitest tests pass.
- Browser, with Firebase and the API mocked in the page (no test user or data created): opening the latest, switching,
  refresh, Back, "New conversation" saving nothing, switching while a reply is pending, errors staying in their own
  conversation, an unknown id, and the drawer at 375px.
- Not checked against the live model: continuing an old conversation. `test_the_agent_remembers_the_conversation` covers
  the memory.
- Found and fixed while testing: `MessageList` and `ChatInput` are siblings and had the same `key`, which left the
  previous conversation's messages on screen. Their keys are now prefixed.
- Known, not from this step: at 375px the app header is 4px too wide on every page.
