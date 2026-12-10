#!/bin/bash
# Applies the project's real migrations, in filename order, after the auth shim.
# Same files `aws amplifygen3 deploy` applies in the cloud.
set -euo pipefail
for file in /migrations/*.sql; do
  echo "applying $(basename "$file")"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$file"
done
