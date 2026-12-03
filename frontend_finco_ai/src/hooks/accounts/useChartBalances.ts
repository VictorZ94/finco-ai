import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Account } from "../../features/ledger/types.ts";
import type { ChartBalances } from "../../features/puc/types.ts";
import { api } from "../../lib/apiClient.ts";
import { endpoints } from "../../lib/endpoints.ts";

export const accountKeys = {
  /** Every accounts query: the postable list and the PUC balances. */
  all: ["accounts"] as const,
  balancesAll: ["accounts", "balances"] as const,
  balances: (month: string) => ["accounts", "balances", month] as const,
};

/** The whole chart with balances as of `month`'s last day. */
export function useChartBalances(month: string) {
  return useQuery({
    queryKey: accountKeys.balances(month),
    queryFn: async () => {
      const { data } = await api.get<ChartBalances>(endpoints.accountBalances(month));
      return data;
    },
    // Keep the previous month on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export interface NewAccount {
  /** A Cuenta (4-digit, level 3) account id. */
  parent: string;
  name: string;
  currency: string;
}

/** Creates a postable sub-account; the PUC and the ledger's account picker refetch. */
export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: NewAccount) => {
      const { data } = await api.post<Account>(endpoints.accounts, payload);
      return data;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: accountKeys.all }),
  });
}
