import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Transaction } from "../../features/ledger/types.ts";
import { api } from "../../lib/apiClient.ts";
import { endpoints } from "../../lib/endpoints.ts";
import { isForeignCurrency } from "../../lib/money.ts";
import { accountKeys } from "../accounts/useChartBalances.ts";
import { dashboardKeys } from "../dashboard/useDashboardSummary.ts";
import { ledgerKeys } from "../ledger/useLedgerQueries.ts";
import { reportKeys } from "../reports/useReports.ts";

export const fxKeys = {
  rate: (currency: string, date: string) => ["fx", "rate", currency, date] as const,
};

export interface Rate {
  currency: string;
  date: string;
  /** COP per 1 unit, e.g. "2235.579622". */
  rate: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day's COP rate for a foreign currency (a past day's rate never changes). Errors when none exists. */
export function useRate(currency: string | undefined, date: string) {
  return useQuery({
    queryKey: fxKeys.rate(currency ?? "", date),
    queryFn: async () => {
      const { data } = await api.get<Rate>(endpoints.fx.rate, { params: { currency, date } });
      return data;
    },
    enabled: isForeignCurrency(currency) && ISO_DATE.test(date),
    staleTime: Infinity,
    retry: false,
  });
}

/** Books (or rebooks) a month's exchange difference on the foreign-currency accounts. */
export function useRevalue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (month: string) => {
      const { data } = await api.post<{ entry: Transaction | null }>(endpoints.fx.revaluations, { month });
      return data.entry;
    },
    onSuccess: () => {
      for (const queryKey of [accountKeys.all, reportKeys.all, dashboardKeys.all, ledgerKeys.transactions]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}
