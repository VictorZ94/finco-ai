import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  ChatMessage,
  Conversation,
  TurnResponse,
} from "../../features/chat/types.ts";
import { api } from "../../lib/apiClient.ts";
import { todayIso } from "../../lib/dates.ts";
import { endpoints } from "../../lib/endpoints.ts";
import { accountKeys } from "../accounts/useChartBalances.ts";
import { dashboardKeys } from "../dashboard/useDashboardSummary.ts";
import { ledgerKeys } from "../ledger/useLedgerQueries.ts";
import { reportKeys } from "../reports/useReports.ts";

export const chatKeys = {
  conversations: ["chat", "conversations"] as const,
  messages: (conversationId: string) => ["chat", "messages", conversationId] as const,
};

/** The user's conversations, latest activity first. */
export function useConversations() {
  return useQuery({
    queryKey: chatKeys.conversations,
    queryFn: async () => {
      const { data } = await api.get<Conversation[]>(endpoints.chat.conversations);
      return data;
    },
  });
}

/** A conversation's messages, oldest first. */
export function useMessages(conversationId: string | undefined) {
  return useQuery({
    queryKey: chatKeys.messages(conversationId ?? ""),
    queryFn: async () => {
      const { data } = await api.get<ChatMessage[]>(endpoints.chat.messages(conversationId!));
      return data;
    },
    enabled: Boolean(conversationId),
  });
}

export function useCreateConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<Conversation>(endpoints.chat.conversations);
      return data;
    },
    onSuccess: (created) => {
      queryClient.setQueryData<Conversation[]>(chatKeys.conversations, (prev) => [created, ...(prev ?? [])]);
      queryClient.setQueryData<ChatMessage[]>(chatKeys.messages(created.id), []);
    },
  });
}

/** Adds the turn's messages to the cache; a saved entry or a new account refreshes the ledger and dashboard. */
function applyTurn(queryClient: QueryClient, conversationId: string, turn: TurnResponse, dropId?: string) {
  // Reopening the conversation mid-reply may have loaded some of these messages already.
  const replaced = new Set([dropId, ...turn.messages.map((message) => message.id)]);
  queryClient.setQueryData<ChatMessage[]>(
    chatKeys.messages(conversationId),
    // Not loaded (left long ago): leave it empty, so opening it fetches the whole history.
    (prev) => prev && [...prev.filter((message) => !replaced.has(message.id)), ...turn.messages],
  );
  void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
  if (turn.transaction) {
    void queryClient.invalidateQueries({ queryKey: ledgerKeys.transactions });
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
    void queryClient.invalidateQueries({ queryKey: accountKeys.balancesAll });
    void queryClient.invalidateQueries({ queryKey: reportKeys.all });
  }
}

interface SendVariables {
  conversationId: string;
  content: string;
  // Also the optimistic message's id; the server uses it to ignore a retried request.
  clientId: string;
}

/** Sends a message; it shows at once, and the agent's reply (and any saved entry) follows. */
export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ conversationId, content, clientId }: SendVariables) => {
      const { data } = await api.post<TurnResponse>(endpoints.chat.messages(conversationId), {
        content,
        client_id: clientId,
        today: todayIso(),
      });
      return data;
    },
    onMutate: async ({ conversationId, content, clientId }) => {
      // A fetch that started before this message would overwrite it.
      await queryClient.cancelQueries({ queryKey: chatKeys.messages(conversationId) });
      await queryClient.cancelQueries({ queryKey: chatKeys.conversations });
      const optimistic: ChatMessage = {
        id: clientId,
        role: "user",
        content,
        data: null,
        created_at: new Date().toISOString(),
      };
      queryClient.setQueryData<ChatMessage[]>(chatKeys.messages(conversationId), (prev) => [
        ...(prev ?? []),
        optimistic,
      ]);
      // Like the server: the first message is the title, and the latest activity goes first.
      queryClient.setQueryData<Conversation[]>(chatKeys.conversations, (prev) => {
        const current = prev?.find((conversation) => conversation.id === conversationId);
        if (!prev || !current) return prev;
        return [
          { ...current, title: current.title || content.slice(0, 120), updated_at: optimistic.created_at },
          ...prev.filter((conversation) => conversation !== current),
        ];
      });
    },
    onSuccess: async (turn, { conversationId, clientId }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.messages(conversationId) });
      applyTurn(queryClient, conversationId, turn, clientId);
    },
    // The server may have kept the user message (e.g. the model was down): show what it has.
    onError: (_error, { conversationId }) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      return queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationId) });
    },
  });
}

/** Answers the pending "create account?" card; the agent then continues (usually saving the entry). */
export function useAnswerProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ conversationId, accept }: { conversationId: string; accept: boolean }) => {
      const { data } = await api.post<TurnResponse>(endpoints.chat.proposal(conversationId), {
        accept,
        today: todayIso(),
      });
      return data;
    },
    onSuccess: async (turn, { conversationId, accept }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.messages(conversationId) });
      // Mirror the server: the answered card stops offering its buttons.
      queryClient.setQueryData<ChatMessage[]>(chatKeys.messages(conversationId), (prev) =>
        prev?.map((message) =>
          message.data?.type === "account_proposal" && message.data.status === "pending"
            ? { ...message, data: { ...message.data, status: accept ? "accepted" : "declined" } }
            : message,
        ),
      );
      applyTurn(queryClient, conversationId, turn);
      // The new account shows up in the ledger picker and the PUC.
      if (accept) void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    },
  });
}
