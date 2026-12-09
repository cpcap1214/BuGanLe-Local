export type Opportunity = {
  id: string;
  jobId: string | null;
  company: string;
  title: string;
  location: string;
  category: string;
  officialUrl: string;
  programUrl: string;
  period: string;
  deadline: string | null;
  method: string;
  note: string;
  checkedAt: string;
  evidence: string;
  companyId?: string;
  reviewedHash?: string;
  departments?: { name: string; description: string }[];
};
export type OpportunityJob = {
  id: string;
  company_id: string;
  company_name: string;
  status: string;
  job_type: string;
  last_seen_at?: string;
  payload: {
    title?: string;
    description?: string;
    employment_type?: string | null;
    locations?: {
      raw?: string;
      city?: string;
      country?: string;
      country_code?: string;
    }[];
    qualifications?: { minimum?: string[]; preferred?: string[] };
    responsibilities?: string[];
    source?: { source_url?: string; apply_url?: string };
  };
};
