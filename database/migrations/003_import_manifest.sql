CREATE TABLE IF NOT EXISTS legacy_imports(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,at timestamptz NOT NULL DEFAULT now(),source_sha256 text NOT NULL,manifest jsonb NOT NULL);
