-- ============================================================
--  GraficaTrack Demo — 01_schema.sql
--  PostgreSQL schema for Supabase.
--
--  This is the exact structure used in production, with table
--  and column names in Spanish (matching the frontend code in
--  app.js). Contains NO real data — structural definition only.
--  Run this first, before 02_rls_policies.sql.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";


-- ════════════════════════════════════════════════════════════
--  ENUMS
-- ════════════════════════════════════════════════════════════
CREATE TYPE estado_pedido AS ENUM (
  'Presupuestado',
  'Pendiente',
  'En Proceso',
  'Listo',
  'Entregado',
  'Cancelado'
);

CREATE TYPE categoria_pedido AS ENUM (
  'grafica',       -- General print, vinyl, sublimation, apparel
  'competicion'     -- Racing liveries: real vehicles or sim-racing
);

CREATE TYPE metodo_cobro AS ENUM (
  'Efectivo',
  'Transferencia',
  'MercadoPago',
  'Cheque',
  'Otro'
);


-- ════════════════════════════════════════════════════════════
--  TABLE: clientes
--  Soft-delete only — never physically removed, to preserve
--  historical order and payment records.
-- ════════════════════════════════════════════════════════════
CREATE TABLE clientes (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre       TEXT        NOT NULL,
  telefono     TEXT,
  email        TEXT,
  activo       BOOLEAN     NOT NULL DEFAULT TRUE,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_clientes_activo ON clientes(activo);
CREATE INDEX idx_clientes_nombre ON clientes USING gin(to_tsvector('spanish', nombre));


-- ════════════════════════════════════════════════════════════
--  TABLE: pedidos (core)
--  Holds only fields common to both order categories.
-- ════════════════════════════════════════════════════════════
CREATE TABLE pedidos (
  id                UUID           PRIMARY KEY DEFAULT uuid_generate_v4(),

  cliente_id        UUID
                    REFERENCES clientes(id)
                    ON DELETE RESTRICT
                    ON UPDATE CASCADE,
  -- Snapshot preserves the name at order time even if the
  -- customer record is later renamed or deactivated.
  cliente_nombre_snapshot TEXT NOT NULL,

  categoria         categoria_pedido NOT NULL,

  fecha_ingreso     DATE        NOT NULL DEFAULT CURRENT_DATE,
  fecha_entrega     DATE,

  estado            estado_pedido NOT NULL DEFAULT 'Pendiente',

  total             NUMERIC(12,2) NOT NULL DEFAULT 0,
  senia             NUMERIC(12,2) NOT NULL DEFAULT 0,

  detalle           TEXT,
  notas             TEXT,
  dispositivo_origen TEXT,

  activo            BOOLEAN     NOT NULL DEFAULT TRUE,
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_pedidos_cliente_id ON pedidos(cliente_id);
CREATE INDEX idx_pedidos_estado     ON pedidos(estado);
CREATE INDEX idx_pedidos_categoria  ON pedidos(categoria);
CREATE INDEX idx_pedidos_activo     ON pedidos(activo);
CREATE INDEX idx_pedidos_fecha_entrega
  ON pedidos(fecha_entrega)
  WHERE fecha_entrega IS NOT NULL AND activo = TRUE;
CREATE INDEX idx_pedidos_detalle_fts
  ON pedidos USING gin(to_tsvector('spanish', COALESCE(detalle, '')));


-- ════════════════════════════════════════════════════════════
--  EXTENSION: pedidos_grafica
--  1:1 extension for categoria = 'grafica'.
-- ════════════════════════════════════════════════════════════
CREATE TABLE pedidos_grafica (
  pedido_id        UUID PRIMARY KEY REFERENCES pedidos(id) ON DELETE CASCADE,
  tipo_trabajo     TEXT NOT NULL,   -- 'Vinilo', 'Sublimación', 'Serigrafía', 'Bordado'
  material         TEXT,
  medidas          TEXT,
  cantidad         INTEGER NOT NULL DEFAULT 1,
  talle            TEXT,
  color_principal  TEXT
);


-- ════════════════════════════════════════════════════════════
--  EXTENSION: pedidos_competicion
--  1:1 extension for categoria = 'competicion'.
--  subcategoria splits 'real' (physical vehicles) from
--  'simracing' (simulator rigs).
-- ════════════════════════════════════════════════════════════
CREATE TABLE pedidos_competicion (
  pedido_id           UUID PRIMARY KEY REFERENCES pedidos(id) ON DELETE CASCADE,
  subcategoria        TEXT NOT NULL DEFAULT 'real'
                       CHECK (subcategoria IN ('real', 'simracing')),
  tipo_vehiculo       TEXT NOT NULL,   -- 'Auto', 'Kart', 'Casco', 'Moto'
  categoria_carrera   TEXT,            -- e.g. 'TC2000', 'Fórmula Renault'
  numero_auto         TEXT,
  piloto              TEXT,
  descripcion_disenio TEXT
);


-- ════════════════════════════════════════════════════════════
--  TABLE: cobros
--  Every payment received after the initial deposit.
--  RESTRICT: a payment is a financial fact, never cascaded away.
-- ════════════════════════════════════════════════════════════
CREATE TABLE cobros (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  pedido_id   UUID        NOT NULL REFERENCES pedidos(id) ON DELETE RESTRICT,
  monto       NUMERIC(12,2) NOT NULL,
  fecha       DATE        NOT NULL DEFAULT CURRENT_DATE,
  metodo      metodo_cobro,
  nota        TEXT,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cobros_pedido_id ON cobros(pedido_id);
CREATE INDEX idx_cobros_fecha     ON cobros(fecha);


-- ════════════════════════════════════════════════════════════
--  TABLE: materiales (inventory)
-- ════════════════════════════════════════════════════════════
CREATE TABLE materiales (
  id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre          TEXT        NOT NULL,
  unidad          TEXT        NOT NULL DEFAULT 'unidad',  -- 'm²', 'kg', 'ml', 'unidad'
  stock_actual    NUMERIC(10,3) NOT NULL DEFAULT 0,
  stock_minimo    NUMERIC(10,3) NOT NULL DEFAULT 0,
  categoria       TEXT,        -- 'Vinilo', 'Tinta', 'Tela', 'Sublimación'
  activo          BOOLEAN     NOT NULL DEFAULT TRUE,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_materiales_activo ON materiales(activo);
CREATE INDEX idx_materiales_stock_bajo
  ON materiales(stock_actual)
  WHERE activo = TRUE;


-- ════════════════════════════════════════════════════════════
--  TABLE: pedido_items
--  Material consumption per order — links inventory to orders.
-- ════════════════════════════════════════════════════════════
CREATE TABLE pedido_items (
  id              UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  pedido_id       UUID        NOT NULL REFERENCES pedidos(id)    ON DELETE CASCADE,
  material_id     UUID        NOT NULL REFERENCES materiales(id) ON DELETE RESTRICT,
  cantidad_usada  NUMERIC(10,3) NOT NULL,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_pedido_items_pedido   ON pedido_items(pedido_id);
CREATE INDEX idx_pedido_items_material ON pedido_items(material_id);


-- ════════════════════════════════════════════════════════════
--  TRIGGERS: auto-update updated_at
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_clientes_updated_at
  BEFORE UPDATE ON clientes
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_pedidos_updated_at
  BEFORE UPDATE ON pedidos
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_materiales_updated_at
  BEFORE UPDATE ON materiales
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();


-- ════════════════════════════════════════════════════════════
--  RPC FUNCTION: ajustar_stock_material
--  Atomic stock adjustment — prevents race conditions when
--  multiple devices update inventory simultaneously.
--  SECURITY DEFINER lets it run with owner privileges so RLS
--  on the underlying table doesn't block the update.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION ajustar_stock_material(
  p_material_id UUID,
  p_delta       NUMERIC
)
RETURNS VOID AS $$
BEGIN
  UPDATE materiales
  SET    stock_actual = stock_actual + p_delta
  WHERE  id = p_material_id AND activo = TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ════════════════════════════════════════════════════════════
--  RPC FUNCTION: fn_caja_diaria
--  Aggregates deposits + follow-up payments for a given date.
--  Cannot be expressed as a simple PostgREST filter because it
--  requires joining pedidos and cobros filtered independently
--  by date.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION fn_caja_diaria(p_fecha DATE)
RETURNS TABLE (
  pedido_id        UUID,
  cliente_nombre   TEXT,
  detalle          TEXT,
  total_pedido     NUMERIC,
  senia_del_dia    NUMERIC,
  cobros_del_dia   NUMERIC,
  saldo_pendiente  NUMERIC,
  estado           TEXT,
  fecha_entrega    DATE
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    p.id                                                      AS pedido_id,
    p.cliente_nombre_snapshot                                 AS cliente_nombre,
    p.detalle,
    p.total                                                   AS total_pedido,
    CASE WHEN p.fecha_ingreso = p_fecha THEN p.senia ELSE 0 END AS senia_del_dia,
    COALESCE(
      (SELECT SUM(c.monto)
       FROM   cobros c
       WHERE  c.pedido_id = p.id
         AND  c.fecha     = p_fecha), 0
    )                                                         AS cobros_del_dia,
    p.total - p.senia - COALESCE(
      (SELECT SUM(c2.monto) FROM cobros c2 WHERE c2.pedido_id = p.id), 0
    )                                                         AS saldo_pendiente,
    p.estado::TEXT,
    p.fecha_entrega
  FROM pedidos p
  WHERE p.activo = TRUE
    AND (
      p.fecha_ingreso = p_fecha
      OR EXISTS (
        SELECT 1 FROM cobros c3
        WHERE  c3.pedido_id = p.id
          AND  c3.fecha     = p_fecha
      )
    )
  ORDER BY p.cliente_nombre_snapshot;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ════════════════════════════════════════════════════════════
--  VIEW: v_pedidos_completos
--  Denormalized read model for paginated table queries.
--  Balance is computed here, never stored, so it can never
--  drift out of sync with actual payment records.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE VIEW v_pedidos_completos AS
SELECT
  p.id,
  p.categoria,
  p.estado,
  p.fecha_ingreso,
  p.fecha_entrega,
  p.total,
  p.senia,
  COALESCE(SUM(c.monto), 0)                            AS cobrado_posterior,
  p.total - p.senia - COALESCE(SUM(c.monto), 0)        AS saldo_pendiente,
  p.detalle,
  p.notas,
  p.dispositivo_origen,
  p.creado_en,
  p.updated_at,
  CASE
    WHEN p.fecha_entrega IS NULL                              THEN 'sin_fecha'
    WHEN p.fecha_entrega < CURRENT_DATE                       THEN 'vencido'
    WHEN p.fecha_entrega = CURRENT_DATE                       THEN 'vence_hoy'
    WHEN p.fecha_entrega <= CURRENT_DATE + INTERVAL '3 days' THEN 'por_vencer'
    ELSE 'ok'
  END                                                         AS alerta_fecha,
  cl.id          AS cliente_id,
  cl.nombre      AS cliente_nombre,
  cl.telefono    AS cliente_telefono,
  p.cliente_nombre_snapshot,
  pg.tipo_trabajo,
  pg.material,
  pg.medidas,
  pg.cantidad,
  pg.talle,
  pc.tipo_vehiculo,
  pc.categoria_carrera,
  pc.numero_auto,
  pc.piloto,
  pc.subcategoria
FROM       pedidos              p
LEFT JOIN  clientes             cl ON cl.id = p.cliente_id
LEFT JOIN  pedidos_grafica      pg ON pg.pedido_id = p.id
LEFT JOIN  pedidos_competicion  pc ON pc.pedido_id = p.id
LEFT JOIN  cobros               c  ON c.pedido_id  = p.id
WHERE p.activo = TRUE
GROUP BY
  p.id, cl.id, pg.pedido_id, pc.pedido_id;
