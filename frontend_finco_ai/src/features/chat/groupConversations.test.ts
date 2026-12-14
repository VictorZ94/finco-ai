import { describe, expect, it } from 'vitest'
import { groupConversations } from './groupConversations.ts'
import type { Conversation } from './types.ts'

const now = new Date(2026, 2, 3, 10, 0) // 3 March 2026, 10:00 local

function at(id: string, date: Date): Conversation {
  return { id, title: id, created_at: date.toISOString(), updated_at: date.toISOString() }
}

function summary(conversations: Conversation[]) {
  return groupConversations(conversations, now).map((group) => [group.label, group.conversations.map((c) => c.id)])
}

describe('groupConversations', () => {
  it('splits on local midnights, across a month end', () => {
    expect(
      summary([
        at('now', now),
        at('midnight', new Date(2026, 2, 3, 0, 0)),
        at('last night', new Date(2026, 2, 2, 23, 59)),
        at('two days ago', new Date(2026, 2, 1, 12, 0)),
        at('seven days ago', new Date(2026, 1, 24, 0, 0)),
        at('eight days ago', new Date(2026, 1, 23, 23, 59)),
      ]),
    ).toEqual([
      ['Today', ['now', 'midnight']],
      ['Yesterday', ['last night']],
      ['Previous 7 days', ['two days ago', 'seven days ago']],
      ['Older', ['eight days ago']],
    ])
  })

  it('drops empty groups and counts a server clock slightly ahead as today', () => {
    expect(groupConversations([], now)).toEqual([])
    expect(summary([at('ahead', new Date(2026, 2, 3, 10, 1))])).toEqual([['Today', ['ahead']]])
  })
})
