export interface Account {
  id: number;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  systemKey?: string;
  isMoney: boolean;
  active: boolean;
  balance: number;
}
/** These follow customers, suppliers and stock, so the server refuses entries typed straight into them. */
export const controlAccounts = ['RECEIVABLE', 'PAYABLE', 'INVENTORY', 'STOCK_IN_TRANSIT'];
export const canPostTo = (a: Account) => a.active && !controlAccounts.includes(a.systemKey ?? '');
