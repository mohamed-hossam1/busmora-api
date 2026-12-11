-- Create the dedicated DBOS system database on first container initialization.
SELECT 'CREATE DATABASE busmora_dbos'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'busmora_dbos')\gexec
