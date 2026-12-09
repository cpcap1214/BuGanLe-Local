'use client';
import OpportunityDirectory from '@/components/opportunities/opportunity-directory';
import { internships, checkedAt, appHref } from '@/lib/internships/data';
import { mergeInternships } from '@/lib/internships/sync';
import { loadInternshipJobs } from '@/lib/internships/load';

export default function InternshipList() {
  return (
    <OpportunityDirectory
      kind="internship"
      initialEntries={internships}
      checkedAt={checkedAt}
      loadJobs={loadInternshipJobs}
      mergeEntries={mergeInternships}
      entryHref={appHref}
    />
  );
}
