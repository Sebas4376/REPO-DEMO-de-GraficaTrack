-- ============================================================
--  GraficaTrack Demo — 02_rls_policies.sql
--  Row Level Security — every table only accepts requests
--  from authenticated sessions. The anon key alone grants
--  no data access, even if leaked.
--
--  Run this AFTER 01_schema.sql and AFTER creating at least
--  one user in Authentication → Users, so you can log in
--  and test immediately.
-- ============================================================

ALTER TABLE clientes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedidos             ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedidos_grafica     ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedidos_competicion ENABLE ROW LEVEL SECURITY;
ALTER TABLE cobros              ENABLE ROW LEVEL SECURITY;
ALTER TABLE materiales          ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedido_items        ENABLE ROW LEVEL SECURITY;

-- Policies: authenticated users get full access.
-- No anon policy exists at all — anonymous requests are
-- rejected by RLS before they ever reach table data.
CREATE POLICY "solo_autenticado" ON clientes
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON pedidos
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON pedidos_grafica
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON pedidos_competicion
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON cobros
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON materiales
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "solo_autenticado" ON pedido_items
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Grants: PostgreSQL-level permissions for the authenticated role.
-- RLS policies alone are not enough — GRANT is a separate layer.
GRANT ALL ON clientes            TO authenticated;
GRANT ALL ON pedidos             TO authenticated;
GRANT ALL ON pedidos_grafica     TO authenticated;
GRANT ALL ON pedidos_competicion TO authenticated;
GRANT ALL ON cobros              TO authenticated;
GRANT ALL ON materiales          TO authenticated;
GRANT ALL ON pedido_items        TO authenticated;
GRANT SELECT ON v_pedidos_completos TO authenticated;

GRANT EXECUTE ON FUNCTION ajustar_stock_material(UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_caja_diaria(DATE)                  TO authenticated;

-- Explicitly revoke anon access — belt and suspenders.
REVOKE ALL ON clientes              FROM anon;
REVOKE ALL ON pedidos               FROM anon;
REVOKE ALL ON pedidos_grafica       FROM anon;
REVOKE ALL ON pedidos_competicion   FROM anon;
REVOKE ALL ON cobros                FROM anon;
REVOKE ALL ON materiales            FROM anon;
REVOKE ALL ON pedido_items          FROM anon;
REVOKE SELECT ON v_pedidos_completos FROM anon;
