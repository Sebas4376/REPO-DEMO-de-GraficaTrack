-- ============================================================
--  GraficaTrack Demo — 03_seed_data.sql
--
--  100% fictional data. No real customer names, phone numbers,
--  order details, or financial figures appear anywhere in this
--  file. Safe to run in any fresh Supabase project to explore
--  the demo with realistic-looking data.
--
--  Run this AFTER 01_schema.sql and 02_rls_policies.sql.
-- ============================================================

-- ── Clientes ───────────────────────────────────────────────
INSERT INTO clientes (id, nombre, telefono, email) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'Imprenta Central',      '+54 9 11 5555-0101', 'contacto@imprentacentral.example'),
  ('a2222222-2222-2222-2222-222222222222', 'Juan Pérez',             '+54 9 11 5555-0102', 'juan.perez@example.com'),
  ('a3333333-3333-3333-3333-333333333333', 'María González',        '+54 9 11 5555-0103', 'maria.g@example.com'),
  ('a4444444-4444-4444-4444-444444444444', 'Racing Team Fenix',      '+54 9 11 5555-0104', 'team@racingfenix.example'),
  ('a5555555-5555-5555-5555-555555555555', 'Karting Club Norte',     '+54 9 11 5555-0105', 'info@kartingnorte.example'),
  ('a6666666-6666-6666-6666-666666666666', 'SimRacing Argentina',    '+54 9 11 5555-0106', 'contacto@simracingar.example'),
  ('a7777777-7777-7777-7777-777777777777', 'Estudio Creativo Sur',   '+54 9 11 5555-0107', 'hola@creativosur.example');


-- ── Materiales (inventario) ────────────────────────────────
INSERT INTO materiales (id, nombre, unidad, stock_actual, stock_minimo, categoria) VALUES
  ('b1111111-1111-1111-1111-111111111111', 'Vinilo blanco mate',         'm²', 45.5, 10,  'Vinilo'),
  ('b2222222-2222-2222-2222-222222222222', 'Vinilo transparente brillo', 'm²', 3.2,  10,  'Vinilo'),   -- stock bajo
  ('b3333333-3333-3333-3333-333333333333', 'Tinta sublimación cian',     'ml', 850,  200, 'Tinta'),
  ('b4444444-4444-4444-4444-444444444444', 'Tinta sublimación magenta',  'ml', 120,  200, 'Tinta'),    -- stock bajo
  ('b5555555-5555-5555-5555-555555555555', 'Tela poliéster blanca',      'm²', 30,   5,   'Tela'),
  ('b6666666-6666-6666-6666-666666666666', 'Remeras algodón talle M',    'unidad', 0, 20,  'Indumentaria'); -- sin stock


-- ── Pedidos: categoría gráfica ─────────────────────────────
INSERT INTO pedidos (id, cliente_id, cliente_nombre_snapshot, categoria, fecha_ingreso, fecha_entrega, estado, total, senia, detalle) VALUES
  ('c1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'Imprenta Central',      'grafica', CURRENT_DATE - 5,  CURRENT_DATE + 2,  'En Proceso', 45000, 20000, '500 Folletos A5 full color, doble faz'),
  ('c2222222-2222-2222-2222-222222222222', 'a2222222-2222-2222-2222-222222222222', 'Juan Pérez',             'grafica', CURRENT_DATE - 3,  CURRENT_DATE,      'Pendiente',  18500,  8000, 'Vinilo decorativo para vidriera, 2m x 1.2m'),
  ('c3333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'María González',        'grafica', CURRENT_DATE - 1,  CURRENT_DATE + 10, 'Presupuestado', 32000, 0, '20 remeras sublimadas, diseño personalizado'),
  ('c4444444-4444-4444-4444-444444444444', 'a7777777-7777-7777-7777-777777777777', 'Estudio Creativo Sur',   'grafica', CURRENT_DATE - 10, CURRENT_DATE - 2, 'Entregado', 27500, 27500, 'Cartelería para local comercial, 4 piezas');

INSERT INTO pedidos_grafica (pedido_id, tipo_trabajo, material, medidas, cantidad) VALUES
  ('c1111111-1111-1111-1111-111111111111', 'Serigrafía',   'Papel ilustración 150g', '14.8cm x 21cm', 500),
  ('c2222222-2222-2222-2222-222222222222', 'Vinilo',       'Vinilo transparente',    '2m x 1.2m',       1),
  ('c3333333-3333-3333-3333-333333333333', 'Sublimación',  'Tela poliéster',         'Talle M',        20),
  ('c4444444-4444-4444-4444-444444444444', 'Vinilo',       'Vinilo blanco mate',     'Varias medidas',  4);


-- ── Pedidos: competición real ──────────────────────────────
INSERT INTO pedidos (id, cliente_id, cliente_nombre_snapshot, categoria, fecha_ingreso, fecha_entrega, estado, total, senia, detalle) VALUES
  ('d1111111-1111-1111-1111-111111111111', 'a4444444-4444-4444-4444-444444444444', 'Racing Team Fenix',  'competicion', CURRENT_DATE - 7, CURRENT_DATE + 1, 'En Proceso', 180000, 90000, 'Livery completa para Fórmula 4, auto #23'),
  ('d2222222-2222-2222-2222-222222222222', 'a5555555-5555-5555-5555-555555555555', 'Karting Club Norte', 'competicion', CURRENT_DATE - 2, CURRENT_DATE + 5, 'Pendiente',    65000, 30000, 'Kit de 6 karts, diseño uniforme del club');

INSERT INTO pedidos_competicion (pedido_id, subcategoria, tipo_vehiculo, categoria_carrera, numero_auto, piloto) VALUES
  ('d1111111-1111-1111-1111-111111111111', 'real', 'Auto', 'Fórmula 4',        '23', 'Diego Martínez'),
  ('d2222222-2222-2222-2222-222222222222', 'real', 'Kart', 'Karting Nacional', '—',  'Equipo del club');


-- ── Pedidos: SimRacing ──────────────────────────────────────
INSERT INTO pedidos (id, cliente_id, cliente_nombre_snapshot, categoria, fecha_ingreso, fecha_entrega, estado, total, senia, detalle) VALUES
  ('e1111111-1111-1111-1111-111111111111', 'a6666666-6666-6666-6666-666666666666', 'SimRacing Argentina', 'competicion', CURRENT_DATE - 4, CURRENT_DATE + 3, 'En Proceso',    42000, 20000, 'Livery para rig de simulador, réplica GT3'),
  ('e2222222-2222-2222-2222-222222222222', 'a6666666-6666-6666-6666-666666666666', 'SimRacing Argentina', 'competicion', CURRENT_DATE,     CURRENT_DATE + 8, 'Presupuestado', 38000,     0, 'Set de 3 volantes personalizados con vinilo');

INSERT INTO pedidos_competicion (pedido_id, subcategoria, tipo_vehiculo, categoria_carrera, numero_auto, piloto) VALUES
  ('e1111111-1111-1111-1111-111111111111', 'simracing', 'Simulador', 'Réplica GT3', '7', 'Usuario Demo'),
  ('e2222222-2222-2222-2222-222222222222', 'simracing', 'Simulador', 'Personalizado', '—', 'SimRacing Argentina');


-- ── Cobros (pagos posteriores a la seña) ───────────────────
INSERT INTO cobros (pedido_id, monto, fecha, metodo, nota) VALUES
  ('c1111111-1111-1111-1111-111111111111', 15000, CURRENT_DATE - 1, 'Transferencia', 'Pago parcial'),
  ('d1111111-1111-1111-1111-111111111111', 50000, CURRENT_DATE,     'Efectivo',      'Segundo pago'),
  ('c4444444-4444-4444-4444-444444444444', 27500, CURRENT_DATE - 2, 'MercadoPago',   'Pago total al retirar');


-- ── Pedido items (consumo de materiales) ───────────────────
INSERT INTO pedido_items (pedido_id, material_id, cantidad_usada) VALUES
  ('c2222222-2222-2222-2222-222222222222', 'b2222222-2222-2222-2222-222222222222', 2.4),
  ('c3333333-3333-3333-3333-333333333333', 'b5555555-5555-5555-5555-555555555555', 5),
  ('d1111111-1111-1111-1111-111111111111', 'b1111111-1111-1111-1111-111111111111', 8);
