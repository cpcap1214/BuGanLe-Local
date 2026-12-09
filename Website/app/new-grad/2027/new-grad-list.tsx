'use client';
import OpportunityDirectory from '@/components/opportunities/opportunity-directory';
import { newGrads, checkedAt, appHref } from '@/lib/new-grad/data';
import { mergeNewGrads } from '@/lib/new-grad/sync';
import { loadNewGradJobs } from '@/lib/new-grad/load';

export default function NewGradList() {
  return (
    <OpportunityDirectory
      kind="new-grad"
      initialEntries={newGrads}
      checkedAt={checkedAt}
      loadJobs={loadNewGradJobs}
      mergeEntries={mergeNewGrads}
      entryHref={appHref}
    />
  );
}
