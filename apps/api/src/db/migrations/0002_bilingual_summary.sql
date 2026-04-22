-- Resumo e structured_summary passam a ser bilíngues (pt-BR + en-US).
-- As colunas antigas `summary` e `structured_summary` continuam existindo
-- mas deixam de ser escritas — nada lê delas. O pipeline novo preenche
-- sempre as duas versões.

ALTER TABLE videos ADD COLUMN summary_pt TEXT;
ALTER TABLE videos ADD COLUMN summary_en TEXT;
ALTER TABLE videos ADD COLUMN structured_summary_pt TEXT;  -- JSON serializado
ALTER TABLE videos ADD COLUMN structured_summary_en TEXT;  -- JSON serializado

-- Copia qualquer dado antigo (fase 1) pra versão pt-BR (resumo stub era pt).
UPDATE videos SET summary_pt = summary WHERE summary IS NOT NULL AND summary_pt IS NULL;
UPDATE videos SET structured_summary_pt = structured_summary
  WHERE structured_summary IS NOT NULL AND structured_summary_pt IS NULL;
