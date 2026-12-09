# Supabase database CA

`supabase-prod-ca-2021.crt` is the public Supabase Root 2021 CA certificate,
copied from the previously verified cloud-preview connection. It contains no
private key or account credentials and expires on 2031-04-26.

The Docker image places it at
`/app/Website/resume-service/certs/supabase-prod-ca-2021.crt`.
The server-only `RESUME_DATABASE_URL` must use that `sslrootcert` path and
`sslmode=verify-full` in production.
