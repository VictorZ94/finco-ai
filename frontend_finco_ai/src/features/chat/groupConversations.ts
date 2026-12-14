import type { Conversation } from './types.ts'

export interface ConversationGroup {
  label: string
  conversations: Conversation[]
}

/** Split the list by last activity, in the user's local days. Keeps the order and drops empty groups. */
export function groupConversations(conversations: Conversation[], now = new Date()): ConversationGroup[] {
  // Local midnight N days ago (the Date constructor handles month ends and DST).
  const daysAgo = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
  const buckets = [
    { label: 'Today', since: daysAgo(0) },
    { label: 'Yesterday', since: daysAgo(1) },
    { label: 'Previous 7 days', since: daysAgo(7) },
    { label: 'Older', since: -Infinity },
  ]
  return buckets
    .map(({ label, since }, index) => {
      const until = index === 0 ? Infinity : buckets[index - 1].since
      return {
        label,
        conversations: conversations.filter(({ updated_at }) => {
          const time = new Date(updated_at).getTime()
          return time >= since && time < until
        }),
      }
    })
    .filter((group) => group.conversations.length > 0)
}
