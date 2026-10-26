import { useParams } from 'react-router';

import { useOrganizations } from '../api/queries';
import type { Organization } from '../api/types';

const LAST_ORG = 'pms:last-org';

export function rememberOrg(id: number) {
  try {
    localStorage.setItem(LAST_ORG, String(id));
  } catch {
    /* storage unavailable: not critical */
  }
}

export function lastOrg(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_ORG));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The organization selected in the URL (`/o/:orgId`), resolved against the user's memberships. */
export function useCurrentOrg(): { orgId: number; org: Organization | undefined; isLoading: boolean } {
  const { orgId } = useParams();
  const id = Number(orgId);
  const orgs = useOrganizations(!!orgId);
  return { orgId: id, org: orgs.data?.results.find((o) => o.id === id), isLoading: orgs.isLoading };
}
