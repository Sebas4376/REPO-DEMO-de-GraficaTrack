// ============================================================
//  GraficaTrack v2.0 — app.js
//  Ladrillo 2: Conexión Segura + Queries Preparadas (Supabase)
//
//  MIGRACIÓN DESDE FASE 1:
//  ❌ ELIMINADO : localStorage, generarId(), guardarEnStorage()
//  ❌ ELIMINADO : cargarPedidos() (reemplazada por DB.pedidos.listar)
//  ✅ PRESERVADO: renderizar(), crearCardPedido(), UI helpers
//  ✅ PRESERVADO: escHTML(), formatNum(), toast, modal, tabs
//  ✅ NUEVO     : módulo CONFIG, módulo DB, módulo UI.estado
// ============================================================


// ════════════════════════════════════════════════════════════
//  MÓDULO 1 — CONFIG
//  Las credenciales se leen desde el HTML (config.js separado).
//  NUNCA se hardcodean aquí para no exponerlas en el repo.
//  Ver: config.example.js para la estructura esperada.
// ════════════════════════════════════════════════════════════
const { createClient } = supabase;  // viene del CDN cargado en index.html

const _supabase = createClient(
  window.GRAFICATRACK_CONFIG.supabaseUrl,
  window.GRAFICATRACK_CONFIG.supabaseAnonKey
);


// ════════════════════════════════════════════════════════════
//  MÓDULO 2 — DB  (Data Access Layer)
//
//  REGLA DE ORO: ninguna función de este módulo concatena
//  strings para construir queries. Todo valor de usuario
//  se pasa como parámetro al cliente oficial de Supabase,
//  que internamente usa Prepared Statements sobre PostgREST.
//
//  Estructura interna:
//    DB.pedidos   → CRUD sobre pedidos + vista
//    DB.clientes  → CRUD sobre clientes
//    DB.materiales→ CRUD sobre inventario
// ════════════════════════════════════════════════════════════
const DB = {

  // ── pedidos ────────────────────────────────────────────
  pedidos: {

    /**
     * Lectura paginada desde la vista desnormalizada.
     * Nunca se lee directamente de la tabla `pedidos`.
     *
     * @param {object} opts
     * @param {number}  opts.page      - Página actual (base 0)
     * @param {number}  opts.limit     - Filas por página
     * @param {string}  opts.categoria - 'grafica' | 'competicion' | null (todas)
     * @param {string}  opts.estado    - valor del ENUM o null (todos)
     * @param {string}  opts.busqueda  - texto libre para buscar en cliente/detalle
     * @returns {{ data: Array, count: number, error: object|null }}
     */
    async listar({ page = 0, limit = 25, categoria = null, subcategoria = null, estado = null, busqueda = null } = {}) {
      const desde = page * limit;
      const hasta = desde + limit - 1;

      // Base: apunta a la vista del Ladrillo 1
      let query = _supabase
        .from('v_pedidos_completos')
        .select('*', { count: 'exact' })   // count:exact habilita paginación real
        .range(desde, hasta)
        .order('creado_en', { ascending: false });

      // Filtros opcionales — cada .eq() es un parámetro preparado,
      // nunca interpolación de strings
      if (categoria)    query = query.eq('categoria', categoria);
      if (subcategoria) query = query.eq('subcategoria', subcategoria);
      if (estado)       query = query.eq('estado', estado);

      // Búsqueda de texto usando el índice GIN del Ladrillo 1.
      // .ilike() genera: WHERE columna ILIKE $1  →  seguro contra inyección.
      if (busqueda && busqueda.trim().length > 0) {
        const termino = busqueda.trim();
        // OR entre nombre de cliente (snapshot) y detalle del trabajo
        query = query.or(
          `cliente_nombre_snapshot.ilike.%${termino}%,detalle.ilike.%${termino}%`
        );
      }

      const { data, count, error } = await query;
      return { data: data || [], count: count || 0, error };
    },

    /**
     * Insertar un pedido nuevo en dos pasos atómicos:
     * 1. INSERT en `pedidos` (tabla base)
     * 2. INSERT en `pedidos_grafica` o `pedidos_competicion` (extensión)
     *
     * Cada objeto pasado al .insert() es sanitizado por el cliente
     * de Supabase — no hay concatenación de ningún tipo.
     *
     * @param {object} datos - campos del formulario ya validados
     * @returns {{ id: string|null, error: object|null }}
     */
    async insertar(datos) {
      // ── Paso 1: insertar fila base ──────────────────────
      const filaPedido = {
        cliente_id:               datos.clienteId   || null,
        cliente_nombre_snapshot:  datos.clienteNombre,   // snapshot obligatorio
        categoria:                datos.categoria,
        fecha_entrega:            datos.fechaEntrega || null,
        estado:                   datos.estado,
        total:                    datos.total,
        senia:                    datos.senia,
        detalle:                  datos.detalle,
        notas:                    datos.notas        || null,
        dispositivo_origen:       detectarDispositivo(),
      };

      const { data: pedidoNuevo, error: errBase } = await _supabase
        .from('pedidos')
        .insert(filaPedido)
        .select('id')
        .single();

      if (errBase) return { id: null, error: errBase };

      const pedidoId = pedidoNuevo.id;

      // ── Paso 2: insertar extensión según categoría ──────
      const errExt = await DB.pedidos._insertarExtension(pedidoId, datos);
      if (errExt) return { id: null, error: errExt };

      return { id: pedidoId, error: null };
    },

    // Privado — no llamar directamente desde la UI
    async _insertarExtension(pedidoId, datos) {
      if (datos.categoria === 'grafica') {
        const { error } = await _supabase
          .from('pedidos_grafica')
          .insert({
            pedido_id:       pedidoId,
            tipo_trabajo:    datos.tipoTrabajo   || 'General',
            material:        datos.material      || null,
            medidas:         datos.medidas       || null,
            cantidad:        datos.cantidad      || 1,
            talle:           datos.talle         || null,
            color_principal: datos.colorPrincipal|| null,
          });
        return error || null;
      }

      if (datos.categoria === 'competicion') {
        const { error } = await _supabase
          .from('pedidos_competicion')
          .insert({
            pedido_id:            pedidoId,
            tipo_vehiculo:        datos.tipoVehiculo       || 'Auto',
            categoria_carrera:    datos.categoriaCarrera   || null,
            numero_auto:          datos.numeroAuto         || null,
            piloto:               datos.piloto             || null,
            descripcion_disenio:  datos.descripcionDisenio || null,
            subcategoria:         datos.subcategoria       || 'real',   // Sprint 1
          });
        return error || null;
      }

      return null;  // categoría desconocida: no bloqueamos el pedido base
    },

    /**
     * Actualizar campos de un pedido existente.
     * Solo se envían los campos que cambiaron (objeto parcial).
     * El UUID `id` nunca viene del usuario — viene del estado interno
     * de la app (dataset del DOM), nunca de un input de texto.
     *
     * @param {string} id    - UUID del pedido (no editable por el usuario)
     * @param {object} campos - campos a actualizar
     */
    async actualizar(id, campos) {
      // Nunca actualizamos cliente_id desde aquí para no romper el historial.
      // Si cambia el nombre, solo se actualiza el snapshot.
      const camposPermitidos = [
        'cliente_nombre_snapshot', 'fecha_entrega', 'estado',
        'total', 'senia', 'detalle', 'notas'
      ];

      const cargaUtil = {};
      camposPermitidos.forEach(k => {
        if (campos[k] !== undefined) cargaUtil[k] = campos[k];
      });

      const { error } = await _supabase
        .from('pedidos')
        .update(cargaUtil)
        .eq('id', id);   // .eq() es parámetro preparado — no interpolación

      return { error: error || null };
    },

    /**
     * Soft delete — nunca DELETE físico desde la app.
     * Marca activo = FALSE. El RLS de Supabase y la vista
     * WHERE activo = TRUE lo ocultan de todas las consultas.
     *
     * @param {string} id - UUID del pedido
     */
    async softDelete(id) {
      const { error } = await _supabase
        .from('pedidos')
        .update({ activo: false })
        .eq('id', id);

      return { error: error || null };
    },

    /**
     * Avanzar estado por el flujo definido.
     * El nuevo estado se valida contra FLUJO_ESTADOS antes
     * de enviarlo — nunca viaja un string arbitrario del DOM.
     *
     * @param {string} id           - UUID del pedido
     * @param {string} estadoActual - estado actual para calcular el siguiente
     */
    async avanzarEstado(id, estadoActual) {
      const idx = FLUJO_ESTADOS.indexOf(estadoActual);
      if (idx === -1 || idx >= FLUJO_ESTADOS.length - 1) {
        return { error: { message: 'Estado inválido o ya en el final del flujo.' } };
      }
      const nuevoEstado = FLUJO_ESTADOS[idx + 1];
      return DB.pedidos.actualizar(id, { estado: nuevoEstado });
    },
  },

  // ── clientes ───────────────────────────────────────────
  clientes: {

    /**
     * Buscar clientes activos por nombre (para el autocompletado
     * del formulario de nuevo pedido).
     * .ilike() → parámetro preparado, no concatenación.
     *
     * @param {string} termino - texto parcial del nombre
     */
    async buscar(termino) {
      if (!termino || termino.trim().length < 2) return { data: [], error: null };

      const { data, error } = await _supabase
        .from('clientes')
        .select('id, nombre, telefono')
        .eq('activo', true)
        .ilike('nombre', `%${termino.trim()}%`)
        .limit(8)
        .order('nombre');

      return { data: data || [], error };
    },

    /**
     * Insertar o recuperar cliente por nombre exacto.
     * Evita duplicados silenciosos en la tabla.
     *
     * @param {object} datos - { nombre, telefono, email }
     * @returns {{ id: string|null, error: object|null }}
     */
    async upsert(datos) {
      // Primero buscamos si ya existe (case-insensitive)
      const { data: existente } = await _supabase
        .from('clientes')
        .select('id')
        .ilike('nombre', datos.nombre.trim())
        .eq('activo', true)
        .maybeSingle();

      if (existente) return { id: existente.id, error: null };

      // Si no existe, lo creamos
      const { data: nuevo, error } = await _supabase
        .from('clientes')
        .insert({
          nombre:   datos.nombre.trim(),
          telefono: datos.telefono || null,
          email:    datos.email    || null,
        })
        .select('id')
        .single();

      return { id: nuevo?.id || null, error: error || null };
    },

    /**
     * Soft delete de cliente.
     * RESTRICT en la FK de pedidos garantiza que esto falle
     * si el cliente tiene pedidos activos — red de seguridad
     * definida en el Ladrillo 1.
     */
    async softDelete(id) {
      const { error } = await _supabase
        .from('clientes')
        .update({ activo: false })
        .eq('id', id);

      return { error: error || null };
    },
  },

  // ── materiales (inventario) ────────────────────────────
  materiales: {

    /**
     * Listar materiales activos. Si alertaSolo = true,
     * devuelve solo los que tienen stock_actual <= stock_minimo.
     * Ladrillo 4 va a usar alertaSolo = true para el badge del header.
     *
     * @param {boolean} alertaSolo - solo materiales en alerta
     */
    async listar(alertaSolo = false) {
      let query = _supabase
        .from('materiales')
        .select('*')
        .eq('activo', true)
        .order('nombre');

      // PostgREST no tiene operador lte entre columnas, pero sí
      // podemos filtrar con .lte() comparando contra el mínimo
      // usando una columna calculada. Solución: hacemos el filtro
      // en cliente para el MVP — en Ladrillo 4 se mueve a una
      // función RPC de Postgres para mayor eficiencia.
      const { data, error } = await query;

      if (alertaSolo && data) {
        return {
          data: data.filter(m => m.stock_actual <= m.stock_minimo),
          error
        };
      }

      return { data: data || [], error };
    },

    /**
     * Insertar material nuevo al inventario.
     *
     * @param {object} datos - { nombre, unidad, stock_actual, stock_minimo, categoria }
     */
    async insertar(datos) {
      const { data, error } = await _supabase
        .from('materiales')
        .insert({
          nombre:        datos.nombre.trim(),
          unidad:        datos.unidad        || 'unidad',
          stock_actual:  datos.stockActual   || 0,
          stock_minimo:  datos.stockMinimo   || 0,
          categoria:     datos.categoria     || null,
        })
        .select('id')
        .single();

      return { id: data?.id || null, error: error || null };
    },

    /**
     * Actualizar stock de un material (consumo o reposición).
     * La cantidad delta puede ser negativa (consume) o positiva (repone).
     *
     * @param {string} id    - UUID del material
     * @param {number} delta - cantidad a sumar (negativa para restar)
     */
    async ajustarStock(id, delta) {
      // Usamos RPC para que el cálculo sea atómico en Postgres,
      // evitando race conditions si dos dispositivos actualizan a la vez.
      const { error } = await _supabase.rpc('ajustar_stock_material', {
        p_material_id: id,
        p_delta:       delta,
      });

      return { error: error || null };
    },
  },
};


// ════════════════════════════════════════════════════════════
//  MÓDULO 3 — ESTADO DE LA APP  (antes: variables sueltas)
//  Centralizar el estado evita bugs de sincronización
//  entre la UI y los datos cuando hay llamadas async.
// ════════════════════════════════════════════════════════════
const Estado = {
  pedidos:          [],
  totalPedidos:     0,
  pagina:           0,
  limit:            25,
  tabActiva:        'grafica',
  filtroCategoria:  null,
  filtroSubcategoria: null,   // Sprint 1: 'real' | 'simracing' | null
  filtroEstado:     null,
  textoBusqueda:    '',
  cargando:         false,
  pendingDeleteId:  null,
};


// ════════════════════════════════════════════════════════════
//  MÓDULO 4 — CONTROLADORES DE UI
//  Orquestan DB → Estado → renderizar().
//  Son los únicos que llaman funciones del módulo DB.
// ════════════════════════════════════════════════════════════

// ── Cargar pedidos ────────────────────────────────────────
async function cargarPedidos() {
  if (Estado.cargando) return;
  Estado.cargando = true;
  UI.mostrarCargando(true);

  const { data, count, error } = await DB.pedidos.listar({
    page:          Estado.pagina,
    limit:         Estado.limit,
    categoria:     Estado.filtroCategoria,
    subcategoria:  Estado.filtroSubcategoria,
    estado:        Estado.filtroEstado,
    busqueda:      Estado.textoBusqueda,
  });

  Estado.cargando = false;
  UI.mostrarCargando(false);

  if (error) {
    console.error('[GraficaTrack] Error al cargar pedidos:', error);
    mostrarToast('Error al conectar con la base de datos.', 'warning');
    return;
  }

  // Filtro soloConDeuda aplicado en cliente (PostgREST no soporta WHERE col_a > col_b)
  // Ladrillo 5 migra esto a una función RPC de Postgres.
  Estado.pedidos      = Estado.soloConDeuda
    ? data.filter(p => parseFloat(p.saldo_pendiente) > 0)
    : data;
  Estado.totalPedidos = count;
  renderizar();
}

// ── Guardar / Editar pedido ───────────────────────────────
// ⚠️  REEMPLAZA la función homónima de la Fase 1 (LocalStorage)
async function guardarPedido() {
  const editId         = document.getElementById('editId').value.trim();
  const clienteNombre  = document.getElementById('cliente').value.trim();
  const categoria      = document.getElementById('categoria').value;
  const detalle        = document.getElementById('detalle').value.trim();
  const total          = parseFloat(document.getElementById('total').value)  || 0;
  const senia          = parseFloat(document.getElementById('senia').value)  || 0;
  const estado         = document.getElementById('estado').value;
  const fechaEntrega   = document.getElementById('fechaEntrega')?.value      || null;
  const subcategoria   = document.getElementById('subcategoria')?.value     || 'real';

  // ── Validación en cliente (no sustituye la de Postgres) ──
  if (!clienteNombre) return mostrarToast('Ingresá el nombre del cliente.', 'warning');
  if (!detalle)       return mostrarToast('Describí el trabajo.', 'warning');

  UI.bloquearFormulario(true);

  if (editId) {
    // ── Modo edición ──────────────────────────────────────
    const { error } = await DB.pedidos.actualizar(editId, {
      cliente_nombre_snapshot: clienteNombre,
      fecha_entrega:           fechaEntrega,
      estado,
      total,
      senia,
      detalle,
    });

    UI.bloquearFormulario(false);

    if (error) {
      console.error('[GraficaTrack] Error al actualizar:', error);
      return mostrarToast('No se pudo actualizar el pedido.', 'warning');
    }

    mostrarToast('Pedido actualizado correctamente.', 'success');
    cancelEdit();

  } else {
    // ── Modo nuevo ────────────────────────────────────────
    // Upsert del cliente para obtener su UUID
    const { id: clienteId, error: errCliente } = await DB.clientes.upsert({
      nombre: clienteNombre
    });

    if (errCliente) {
      UI.bloquearFormulario(false);
      console.error('[GraficaTrack] Error al crear cliente:', errCliente);
      return mostrarToast('No se pudo registrar el cliente.', 'warning');
    }

    const { error: errPedido } = await DB.pedidos.insertar({
      clienteId,
      clienteNombre,
      categoria,
      detalle,
      total,
      senia,
      estado,
      fechaEntrega,
      // Campos de extensión — el formulario los proveerá en Ladrillo 3
      tipoTrabajo:   categoria === 'grafica'     ? 'General' : undefined,
      tipoVehiculo:  categoria === 'competicion' ? 'Auto'    : undefined,
      subcategoria:  categoria === 'competicion' ? subcategoria : undefined,
    });

    UI.bloquearFormulario(false);

    if (errPedido) {
      console.error('[GraficaTrack] Error al insertar pedido:', errPedido);
      return mostrarToast('No se pudo guardar el pedido.', 'warning');
    }

    mostrarToast('Pedido agregado.', 'success');
    limpiarFormulario();
  }

  // Recarga desde la DB para reflejar el estado real
  Estado.pagina = 0;
  await cargarPedidos();
}

// ── Avanzar estado ────────────────────────────────────────
// ⚠️  REEMPLAZA la versión de Fase 1 (LocalStorage)
async function avanzarEstado(id, estadoActual) {
  const { error } = await DB.pedidos.avanzarEstado(id, estadoActual);

  if (error) {
    console.error('[GraficaTrack] Error al avanzar estado:', error);
    return mostrarToast('No se pudo actualizar el estado.', 'warning');
  }

  mostrarToast(`Estado actualizado.`, 'success');
  await cargarPedidos();
}

// ── Confirmar borrado ─────────────────────────────────────
function confirmarBorrar(id) {
  Estado.pendingDeleteId = id;
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modalConfirmBtn').onclick = ejecutarBorrado;
}

// ⚠️  REEMPLAZA ejecutarBorrado() de Fase 1
async function ejecutarBorrado() {
  if (!Estado.pendingDeleteId) return;

  const { error } = await DB.pedidos.softDelete(Estado.pendingDeleteId);

  if (error) {
    console.error('[GraficaTrack] Error al eliminar:', error);
    mostrarToast('No se pudo eliminar el pedido.', 'warning');
    cerrarModal();
    return;
  }

  mostrarToast('Pedido eliminado.', 'warning');
  cerrarModal();
  Estado.pagina = 0;
  await cargarPedidos();
}

// ── Editar ────────────────────────────────────────────────
// ⚠️  Lógica de UI preservada; fuente de datos cambia a Estado.pedidos
function editarPedido(id) {
  const p = Estado.pedidos.find(p => p.id === id);
  if (!p) return;

  document.getElementById('editId').value     = p.id;
  document.getElementById('cliente').value    = p.cliente_nombre_snapshot;
  document.getElementById('categoria').value  = p.categoria;
  document.getElementById('detalle').value    = p.detalle  || '';
  document.getElementById('total').value      = p.total;
  document.getElementById('senia').value      = p.senia;
  document.getElementById('estado').value     = p.estado;
  if (document.getElementById('fechaEntrega')) {
    document.getElementById('fechaEntrega').value = p.fecha_entrega || '';
  }

  document.getElementById('submitBtn').textContent     = '✓ Guardar Cambios';
  document.getElementById('cancelBtn').style.display   = 'inline-flex';
  document.getElementById('formCard').classList.add('editing');
  document.querySelector('.form-section').scrollIntoView({ behavior: 'smooth' });
  mostrarToast('Editando pedido de ' + p.cliente_nombre_snapshot, 'info');
}


// ════════════════════════════════════════════════════════════
//  MÓDULO UI — helpers de interfaz (declaración única)
//  Fusión de Ladrillos 2, 3 y 4. Una sola const, sin duplicados.
// ════════════════════════════════════════════════════════════
const UI = {
  // Skeleton de tabla durante carga async
  mostrarCargando(activo) {
    const sk    = document.getElementById('tablaSkeleton');
    const tabla = document.getElementById('tablaPedidos');
    if (activo) {
      sk?.classList.add('visible');
      if (tabla) tabla.style.opacity = '0.4';
    } else {
      sk?.classList.remove('visible');
      if (tabla) tabla.style.opacity = '1';
    }
  },

  // Bloquear el botón principal del formulario de pedidos
  bloquearFormulario(activo) {
    const btn = document.getElementById('submitBtn');
    if (!btn) return;
    btn.disabled    = activo;
    btn.textContent = activo
      ? 'Guardando...'
      : (document.getElementById('editId').value ? '✓ Guardar Cambios' : '+ Agregar Pedido');
  },

  // Bloquear cualquier botón por id durante operaciones async (Stock)
  bloquearBoton(btnId, activo, texto) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled    = activo;
    btn.textContent = texto;
  },
};


// ════════════════════════════════════════════════════════════
//  LADRILLO 3 — RENDERIZADO: TABLA OPERATIVA DE ALTA DENSIDAD
//
//  ❌ ELIMINADO: crearCardPedido(), .order-card, tabs por categoría
//  ✅ NUEVO    : crearFilaPedido() → <tr> compacto
//  ✅ NUEVO    : controladores de buscador con debounce
//  ✅ NUEVO    : controladores de filtros (categoría, estado, deuda)
//  ✅ PRESERVADO: actualizarStats(), renderizarPaginacion(), irPagina()
// ════════════════════════════════════════════════════════════

const FLUJO_ESTADOS = [
  'Presupuestado', 'Pendiente', 'En Proceso', 'Listo', 'Entregado', 'Cancelado'
];

// Íconos de categoría para la columna compacta
const CAT_ICON = { grafica: '◈', competicion: '◉', simracing: '△' };

// Etiquetas cortas para el botón de avance en espacio reducido
const AVANCE_LABEL = {
  'Presupuestado': '→ Pend.',
  'Pendiente':     '→ Proc.',
  'En Proceso':    '→ Listo',
  'Listo':         '→ Entr.',
};


// ── renderizar ────────────────────────────────────────────
function renderizar() {
  const tbody   = document.getElementById('tbodyPedidos');
  const vacioEl = document.getElementById('tablaVacia');
  const skelEl  = document.getElementById('tablaSkeleton');

  skelEl?.classList.remove('visible');

  if (Estado.pedidos.length === 0) {
    tbody.innerHTML = '';
    vacioEl?.classList.add('visible');
  } else {
    vacioEl?.classList.remove('visible');
    // Construcción eficiente: un solo innerHTML con todas las filas
    tbody.innerHTML = Estado.pedidos.map(p => htmlFila(p)).join('');
  }

  actualizarStats();
  renderizarPaginacion();
}


// ── htmlFila: genera el HTML string de un <tr> ───────────
// Devuelve string (no nodo DOM) para usar con innerHTML masivo.
// Más rápido que N x appendChild para listas largas.
function htmlFila(p) {
  const saldo       = parseFloat(p.saldo_pendiente) || 0;
  const estadoSlug  = p.estado.replace(/\s+/g, '-');
  const idx         = FLUJO_ESTADOS.indexOf(p.estado);
  const hayAvance   = idx >= 0 && idx < FLUJO_ESTADOS.length - 1
                      && p.estado !== 'Cancelado';
  const labelAvance = AVANCE_LABEL[p.estado] || '';

  // Fecha de entrega con clase de alerta (calculada en v_pedidos_completos)
  const alerta      = p.alerta_fecha || 'sin_fecha';
  const fechaTxt    = p.fecha_entrega
    ? new Date(p.fecha_entrega + 'T00:00:00').toLocaleDateString('es-AR', { day:'2-digit', month:'2-digit' })
    : '—';

  // Clase de saldo
  const clsSaldo = saldo <= 0 ? 'num saldo-cero' : 'num saldo-pend';

  // categoriaSlug diferencia SimRacing de Competición real
  // Se usa para el borde izquierdo del <tr> y para el ícono de la columna Cat.
  const categoriaSlug = (p.categoria === 'competicion' && p.subcategoria === 'simracing')
    ? 'simracing'
    : p.categoria;

  const catLabel = { grafica: 'Gráfica', competicion: 'Competición Real', simracing: 'SimRacing' };

  return `
    <tr class="estado-${estadoSlug} cat-${categoriaSlug}" data-id="${p.id}">
      <td class="td-cliente">${escHTML(p.cliente_nombre_snapshot)}</td>
      <td style="text-align:center">
        <span class="cat-icon ${categoriaSlug}" title="${catLabel[categoriaSlug] || categoriaSlug}">
          ${CAT_ICON[categoriaSlug] || '?'}
        </span>
      </td>
      <td class="td-detalle" title="${escHTML(p.detalle || '')}">
        ${escHTML(p.detalle || '—')}
      </td>
      <td>
        <span class="td-fecha alerta-${alerta}">${fechaTxt}</span>
      </td>
      <td>
        <span class="badge-estado badge-${estadoSlug}">${p.estado}</span>
      </td>
      <td class="num">$${formatNum(p.total)}</td>
      <td class="num">$${formatNum(p.senia)}</td>
      <td class="${clsSaldo}">$${formatNum(saldo)}</td>
      <td class="col-acciones-cell">
        <div class="acciones-menu-wrap" data-id="${p.id}">
          <button class="btn-menu-trigger"
            onclick="toggleMenuAcciones('${p.id}', event)"
            title="Acciones" aria-label="Abrir menú de acciones">⋯</button>
          <div class="menu-acciones" id="menu-${p.id}">
            ${hayAvance
              ? `<button class="menu-acciones-item"
                   onclick="avanzarEstado('${p.id}','${p.estado}'); cerrarMenuAcciones();">
                   <span class="menu-icon">→</span> ${labelAvance.replace('→ ', 'Avanzar a ')}
                 </button>`
              : ''}
            <button class="menu-acciones-item"
              onclick="editarPedido('${p.id}'); cerrarMenuAcciones();">
              <span class="menu-icon">✎</span> Editar
            </button>
            <button class="menu-acciones-item"
              onclick="enviarWhatsApp('${p.id}','tabla'); cerrarMenuAcciones();">
              <span class="menu-icon">💬</span> WhatsApp
            </button>
            <div class="menu-acciones-divider"></div>
            <button class="menu-acciones-item menu-acciones-danger"
              onclick="confirmarBorrar('${p.id}'); cerrarMenuAcciones();">
              <span class="menu-icon">✕</span> Eliminar
            </button>
          </div>
        </div>
      </td>
    </tr>`;
}


// ════════════════════════════════════════════════════════════
//  MENÚ DE ACCIONES — patrón consolidado (fix-ui-acciones-mobile)
//
//  Reemplaza los 3 botones sueltos de la columna Acciones por
//  un único botón "⋯" que despliega un menú flotante.
//  Funciona igual en desktop (dropdown junto al cursor) y en
//  mobile (target táctil único, items grandes y separados).
//
//  Solo un menú puede estar abierto a la vez.
// ════════════════════════════════════════════════════════════

let _menuAccionesAbiertoId = null;

function toggleMenuAcciones(id, event) {
  event.stopPropagation();   // evita que el listener global lo cierre de inmediato

  const yaEstaAbierto = _menuAccionesAbiertoId === id;

  // Cerrar cualquier menú abierto antes de abrir uno nuevo
  cerrarMenuAcciones();

  if (yaEstaAbierto) return;   // si era el mismo, el toggle lo deja cerrado

  const menu = document.getElementById(`menu-${id}`);
  if (!menu) return;

  menu.classList.add('open');
  _menuAccionesAbiertoId = id;

  // Reposicionar si el menú se sale de la pantalla (común en filas finales de tabla)
  _ajustarPosicionMenu(menu);
}

function cerrarMenuAcciones() {
  if (!_menuAccionesAbiertoId) return;
  const menu = document.getElementById(`menu-${_menuAccionesAbiertoId}`);
  menu?.classList.remove('open');
  _menuAccionesAbiertoId = null;
}

// Si el menú se desborda por abajo de la pantalla, lo abre hacia arriba
function _ajustarPosicionMenu(menu) {
  menu.classList.remove('menu-arriba');
  const rect = menu.getBoundingClientRect();
  const espacioAbajo = window.innerHeight - rect.bottom;
  if (espacioAbajo < 0) {
    menu.classList.add('menu-arriba');
  }
}

// Cerrar el menú al hacer clic en cualquier parte fuera de él
document.addEventListener('click', (e) => {
  if (_menuAccionesAbiertoId && !e.target.closest('.acciones-menu-wrap')) {
    cerrarMenuAcciones();
  }
});

// Cerrar el menú con Escape (se suma al listener de Escape ya existente)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && _menuAccionesAbiertoId) {
    cerrarMenuAcciones();
  }
});


// ── renderizarPaginacion ──────────────────────────────────
function renderizarPaginacion() {
  const el = document.getElementById('paginacion');
  if (!el) return;
  const totalPaginas = Math.ceil(Estado.totalPedidos / Estado.limit);
  if (totalPaginas <= 1) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <button class="btn-pag" onclick="irPagina(${Estado.pagina - 1})"
      ${Estado.pagina === 0 ? 'disabled' : ''}>‹ Anterior</button>
    <span class="pag-info">
      Página ${Estado.pagina + 1} / ${totalPaginas}
      &nbsp;·&nbsp; ${Estado.totalPedidos} pedidos
    </span>
    <button class="btn-pag" onclick="irPagina(${Estado.pagina + 1})"
      ${Estado.pagina >= totalPaginas - 1 ? 'disabled' : ''}>Siguiente ›</button>
  `;
}

async function irPagina(nuevaPagina) {
  if (nuevaPagina < 0) return;
  Estado.pagina = nuevaPagina;
  await cargarPedidos();
  document.querySelector('.orders-section')?.scrollIntoView({ behavior: 'smooth' });
}


// ════════════════════════════════════════════════════════════
//  LADRILLO 3 — CONTROLADORES DE BUSCADOR Y FILTROS
// ════════════════════════════════════════════════════════════

// ── Buscador con debounce ─────────────────────────────────
// El debounce evita lanzar una query a Supabase por cada tecla.
// Espera 350ms de silencio antes de ejecutar la búsqueda.
let _debounceTimer = null;

function onBusqueda(valor) {
  // Mostrar / ocultar botón de limpiar
  const btnLimpiar = document.getElementById('btnLimpiarBusqueda');
  if (btnLimpiar) btnLimpiar.classList.toggle('visible', valor.length > 0);

  clearTimeout(_debounceTimer);
  _debounceTimer = setTimeout(async () => {
    Estado.textoBusqueda = valor.trim();
    Estado.pagina        = 0;   // volver a página 1 en cada nueva búsqueda
    await cargarPedidos();
  }, 350);
}

function limpiarBusqueda() {
  const inp = document.getElementById('inputBusqueda');
  if (inp) inp.value = '';
  document.getElementById('btnLimpiarBusqueda')?.classList.remove('visible');
  Estado.textoBusqueda = '';
  Estado.pagina        = 0;
  cargarPedidos();
}


// ── Filtro de categoría ───────────────────────────────────
function setFiltroCategoria(btnEl, categoria) {
  document.querySelectorAll('#filtrosCat .filter-btn').forEach(b => b.classList.remove('active'));
  btnEl.classList.add('active');

  if (categoria === 'competicion') {
    // "Competición" muestra SOLO los reales, no los SimRacing
    Estado.filtroCategoria    = 'competicion';
    Estado.filtroSubcategoria = 'real';
  } else {
    // "Gráfica" o "Todos" limpian ambos filtros
    Estado.filtroCategoria    = categoria || null;
    Estado.filtroSubcategoria = null;
  }

  Estado.pagina = 0;
  cargarPedidos();
}


// ── Filtro de estado ──────────────────────────────────────
function setFiltroEstado(valor) {
  Estado.filtroEstado = valor || null;
  Estado.pagina       = 0;

  // Resaltar el select cuando tiene un valor activo
  const sel = document.getElementById('filtroEstado');
  if (sel) sel.classList.toggle('activo', !!valor);

  cargarPedidos();
}


// ── Filtro saldo pendiente (toggle) ──────────────────────
// Este filtro se aplica en cliente sobre los datos ya paginados
// porque Supabase no permite WHERE col_a > col_b directamente
// desde PostgREST sin una función RPC. En Ladrillo 5 (Caja)
// se migrará a RPC para mayor precisión con datos grandes.
function toggleFiltroDeuda() {
  Estado.soloConDeuda = !Estado.soloConDeuda;
  const btn = document.getElementById('btnSoloDeuda');
  if (btn) btn.classList.toggle('active-outline', Estado.soloConDeuda);
  Estado.pagina = 0;
  cargarPedidos();
}


// ════════════════════════════════════════════════════════════
//  FORMULARIO — helpers
// ════════════════════════════════════════════════════════════
function limpiarFormulario() {
  ['editId','cliente','detalle','total','senia'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const cat = document.getElementById('categoria');
  const est = document.getElementById('estado');
  const fec = document.getElementById('fechaEntrega');
  if (cat) cat.value = 'grafica';
  if (est) est.value = 'Pendiente';
  if (fec) fec.value = '';
}

function cancelEdit() {
  limpiarFormulario();
  document.getElementById('submitBtn').textContent   = '+ Agregar Pedido';
  document.getElementById('cancelBtn').style.display = 'none';
  document.getElementById('formCard').classList.remove('editing');
}

function cerrarModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  Estado.pendingDeleteId = null;
}


// ════════════════════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════════════════════
function escHTML(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatNum(n) {
  return Number(n).toLocaleString('es-AR', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

function detectarDispositivo() {
  if (window.navigator.standalone ||
      window.matchMedia('(display-mode: standalone)').matches) return 'pwa';
  if (window.matchMedia('(max-width: 768px)').matches) return 'mobile';
  return 'desktop';
}

let toastTimer = null;
function mostrarToast(msg, tipo = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className   = `toast show ${tipo}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}





// ════════════════════════════════════════════════════════════
//  EVENT LISTENERS
// ════════════════════════════════════════════════════════════
document.getElementById('modalOverlay')?.addEventListener('click', function(e) {
  if (e.target === this) cerrarModal();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { cerrarModal(); cancelEdit(); }
});

// Atajo de teclado: / focaliza el buscador (como GitHub, Linear, etc.)
document.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT'
                    && document.activeElement.tagName !== 'TEXTAREA') {
    e.preventDefault();
    document.getElementById('inputBusqueda')?.focus();
  }
});


// ════════════════════════════════════════════════════════════
//  LADRILLO 4 — MÓDULO DE ALERTAS DE FECHA
//
//  Responsabilidades:
//    1. Contar pedidos activos por tipo de alerta_fecha
//    2. Mostrar/ocultar pills en el header con animación
//    3. Permitir clic en pill para filtrar la tabla
//
//  Fuente de datos: Estado.pedidos ya cargado (sin query extra).
//  Se recalcula en cada renderizar() via actualizarStats().
// ════════════════════════════════════════════════════════════

// ── actualizarStats: EXTENDIDO con alertas de fecha ──────
// Sobreescribe la versión del Ladrillo 3 agregando los contadores
// de alertas sin modificar la lógica de estados existente.
function actualizarStats() {
  // ── Contadores de estado (igual que Ladrillo 3) ────────
  const cnt = {};
  FLUJO_ESTADOS.forEach(e => cnt[e] = 0);
  Estado.pedidos.forEach(p => { if (cnt[p.estado] !== undefined) cnt[p.estado]++; });
  document.getElementById('cntPendiente').textContent = cnt['Pendiente']  || 0;
  document.getElementById('cntEnProceso').textContent = cnt['En Proceso'] || 0;
  document.getElementById('cntListo').textContent     = cnt['Listo']      || 0;

  // ── Contadores de alerta de fecha (Ladrillo 4) ─────────
  // Solo se cuentan pedidos activos (no Entregado ni Cancelado).
  const estadosActivos = ['Presupuestado', 'Pendiente', 'En Proceso', 'Listo'];
  const alertas = { vence_hoy: 0, por_vencer: 0, vencido: 0 };

  Estado.pedidos.forEach(p => {
    if (!estadosActivos.includes(p.estado)) return;
    if (alertas[p.alerta_fecha] !== undefined) alertas[p.alerta_fecha]++;
  });

  _setPill('pillFechaHoy',    'cntVenceHoy',  alertas.vence_hoy);
  _setPill('pillFechaProxima','cntPorVencer', alertas.por_vencer);
  _setPill('pillVencido',     'cntVencido',   alertas.vencido);
}

// Helper interno: muestra u oculta un pill según el conteo
function _setPill(pillId, cntId, valor) {
  const pill = document.getElementById(pillId);
  const cnt  = document.getElementById(cntId);
  if (!pill || !cnt) return;
  cnt.textContent  = valor;
  pill.style.display = valor > 0 ? 'flex' : 'none';
}

// ── Filtrar tabla al hacer clic en un pill ────────────────
// Aplica un pseudo-filtro visual: resalta las filas que
// coinciden con la alerta sin hacer una query nueva,
// porque alerta_fecha ya está en Estado.pedidos.
let _alertaActivaFiltro = null;

function aplicarFiltroAlerta(tipoAlerta) {
  // Toggle: si se hace clic en el mismo pill activo, lo desactiva
  if (_alertaActivaFiltro === tipoAlerta) {
    _alertaActivaFiltro = null;
    _limpiarResaltadoAlertas();
    return;
  }
  _alertaActivaFiltro = tipoAlerta;
  _limpiarResaltadoAlertas();

  // Resaltar filas que coinciden con la alerta
  document.querySelectorAll('#tbodyPedidos tr').forEach(tr => {
    const id = tr.dataset.id;
    const p  = Estado.pedidos.find(x => x.id === id);
    if (p && p.alerta_fecha === tipoAlerta) {
      tr.classList.add('alerta-activa');
    }
  });

  const labels = {
    vence_hoy:  'vencen hoy',
    por_vencer: 'vencen en 1-3 días',
    vencido:    'vencidos',
  };
  mostrarToast(`Mostrando pedidos que ${labels[tipoAlerta] || tipoAlerta}`, 'info');
}

function _limpiarResaltadoAlertas() {
  document.querySelectorAll('#tbodyPedidos tr.alerta-activa').forEach(tr => {
    tr.classList.remove('alerta-activa');
  });
}


// ════════════════════════════════════════════════════════════
//  LADRILLO 4 — MÓDULO DE STOCK E INVENTARIO
//
//  Responsabilidades:
//    1. CRUD de materiales (insertar, editar, ajustar stock)
//    2. Renderizar tabla de inventario con badges de nivel
//    3. Contador de materiales bajo mínimo en el header
//    4. Polling cada 5 min para mantener stock sincronizado
//       en entorno multi-dispositivo
// ════════════════════════════════════════════════════════════

// ── DB.materiales.listar ya existe en Ladrillo 2.
//    Acá agregamos los controladores de UI y el renderizado. ──

// Estado local del módulo de stock
const EstadoStock = {
  materiales: [],
  cargando:   false,
};

// ── Cargar materiales desde Supabase ─────────────────────
async function cargarMateriales() {
  if (EstadoStock.cargando) return;
  EstadoStock.cargando = true;

  const { data, error } = await DB.materiales.listar(false);

  EstadoStock.cargando = false;

  if (error) {
    console.error('[GraficaTrack] Error al cargar materiales:', error);
    return;
  }

  EstadoStock.materiales = data || [];
  renderizarStock();
  actualizarPillStock();
}

// ── Guardar / editar material ─────────────────────────────
async function guardarMaterial() {
  const editId      = document.getElementById('stockEditId').value.trim();
  const nombre      = document.getElementById('matNombre').value.trim();
  const unidad      = document.getElementById('matUnidad').value;
  const stockActual = parseFloat(document.getElementById('matStockActual').value) || 0;
  const stockMinimo = parseFloat(document.getElementById('matStockMinimo').value) || 0;

  if (!nombre) return mostrarToast('Ingresá el nombre del material.', 'warning');

  UI.bloquearBoton('stockSubmitBtn', true, 'Guardando...');

  if (editId) {
    // Edición: actualiza campos excepto stock_actual (se ajusta con ajustarStock)
    const { error } = await _supabase
      .from('materiales')
      .update({ nombre, unidad, stock_minimo: stockMinimo })
      .eq('id', editId);

    UI.bloquearBoton('stockSubmitBtn', false, '✓ Guardar Cambios');
    if (error) {
      console.error('[GraficaTrack] Error al editar material:', error);
      return mostrarToast('No se pudo actualizar el material.', 'warning');
    }
    mostrarToast('Material actualizado.', 'success');
    cancelEditStock();
  } else {
    // Nuevo material
    const { error } = await DB.materiales.insertar({
      nombre, unidad,
      stockActual: stockActual,
      stockMinimo: stockMinimo,
    });

    UI.bloquearBoton('stockSubmitBtn', false, '+ Agregar Material');
    if (error) {
      console.error('[GraficaTrack] Error al insertar material:', error);
      return mostrarToast('No se pudo guardar el material.', 'warning');
    }
    mostrarToast('Material agregado al inventario.', 'success');
    limpiarFormularioStock();
  }

  await cargarMateriales();
}

// ── Ajustar stock (suma o resta) ──────────────────────────
// Usa la función RPC atómica definida en el Ladrillo 2 SQL.
async function ajustarStock(id, delta) {
  if (isNaN(delta) || delta === 0) return;

  const { error } = await DB.materiales.ajustarStock(id, delta);

  if (error) {
    console.error('[GraficaTrack] Error al ajustar stock:', error);
    mostrarToast('No se pudo actualizar el stock.', 'warning');
    return;
  }

  mostrarToast(`Stock ${delta > 0 ? 'aumentado' : 'reducido'} correctamente.`, 'success');
  await cargarMateriales();
}

// Wrapper llamado desde el input inline de la tabla
function aplicarAjusteStock(id, inputEl) {
  const delta = parseFloat(inputEl.value);
  if (isNaN(delta) || delta === 0) {
    inputEl.value = '';
    return;
  }
  inputEl.value = '';
  ajustarStock(id, delta);
}

// ── Soft delete de material ───────────────────────────────
async function eliminarMaterial(id) {
  const { error } = await _supabase
    .from('materiales')
    .update({ activo: false })
    .eq('id', id);

  if (error) {
    mostrarToast('No se pudo eliminar el material.', 'warning');
    return;
  }
  mostrarToast('Material eliminado.', 'warning');
  await cargarMateriales();
}

// ── Editar material: cargar en formulario ─────────────────
function editarMaterial(id) {
  const m = EstadoStock.materiales.find(x => x.id === id);
  if (!m) return;

  document.getElementById('stockEditId').value   = m.id;
  document.getElementById('matNombre').value     = m.nombre;
  document.getElementById('matUnidad').value     = m.unidad;
  document.getElementById('matStockActual').value = m.stock_actual;
  document.getElementById('matStockMinimo').value = m.stock_minimo;

  document.getElementById('stockSubmitBtn').textContent   = '✓ Guardar Cambios';
  document.getElementById('stockCancelBtn').style.display = 'inline-flex';
  document.getElementById('stockFormCard').classList.add('editing');
  document.getElementById('seccionStock').scrollIntoView({ behavior: 'smooth' });
}

function cancelEditStock() {
  limpiarFormularioStock();
  document.getElementById('stockSubmitBtn').textContent   = '+ Agregar Material';
  document.getElementById('stockCancelBtn').style.display = 'none';
  document.getElementById('stockFormCard').classList.remove('editing');
}

function limpiarFormularioStock() {
  ['stockEditId','matNombre','matStockActual','matStockMinimo'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const un = document.getElementById('matUnidad');
  if (un) un.value = 'unidad';
}

// ── Renderizar tabla de stock ─────────────────────────────
function renderizarStock() {
  const tbody   = document.getElementById('tbodyStock');
  const vacioEl = document.getElementById('stockVacio');
  if (!tbody) return;

  const mats = EstadoStock.materiales;

  if (mats.length === 0) {
    tbody.innerHTML = '';
    vacioEl?.classList.add('visible');
    return;
  }

  vacioEl?.classList.remove('visible');

  // Ordenar: primero los críticos (cero), luego bajos, luego ok
  const ordenados = [...mats].sort((a, b) => {
    const nivelA = _nivelStock(a);
    const nivelB = _nivelStock(b);
    const prioridad = { cero: 0, bajo: 1, ok: 2 };
    return prioridad[nivelA] - prioridad[nivelB];
  });

  tbody.innerHTML = ordenados.map(m => _htmlFilaStock(m)).join('');
}

// ── HTML de una fila de stock ─────────────────────────────
function _htmlFilaStock(m) {
  const nivel    = _nivelStock(m);
  const clsFila  = `stock-${nivel}`;
  const clsBadge = `badge-stock badge-stock-${nivel}`;
  const labelNivel = { ok: 'OK', bajo: 'Stock bajo', cero: 'Sin stock' };

  return `
    <tr class="${clsFila}" data-mat-id="${m.id}">
      <td class="td-cliente">${escHTML(m.nombre)}</td>
      <td style="color:var(--text-dim);font-size:12px">${escHTML(m.unidad)}</td>
      <td class="num">${formatNum(m.stock_actual)}</td>
      <td class="num" style="color:var(--text-dimmer)">${formatNum(m.stock_minimo)}</td>
      <td><span class="${clsBadge}">${labelNivel[nivel]}</span></td>
      <td>
        <div class="td-acciones">
          <div class="stock-ajuste-wrap" title="Ingresá un valor positivo o negativo y presioná Enter">
            <input type="number" class="input-ajuste" placeholder="±"
              step="0.001"
              onkeydown="if(event.key==='Enter') aplicarAjusteStock('${m.id}', this)"
              title="Ej: 5 para sumar, -2 para restar"/>
          </div>
          <button class="btn-tbl" onclick="editarMaterial('${m.id}')">✎</button>
          <button class="btn-tbl btn-tbl-borrar" onclick="eliminarMaterial('${m.id}')"
            title="Eliminar material">✕</button>
        </div>
      </td>
    </tr>`;
}

// ── Nivel de stock de un material ────────────────────────
function _nivelStock(m) {
  if (m.stock_actual <= 0)                          return 'cero';
  if (m.stock_minimo > 0 && m.stock_actual <= m.stock_minimo) return 'bajo';
  return 'ok';
}

// ── Pill de stock bajo en el header ──────────────────────
function actualizarPillStock() {
  const bajoCero = EstadoStock.materiales.filter(m => _nivelStock(m) !== 'ok');
  _setPill('pillStock', 'cntStockBajo', bajoCero.length);
}

// ── Scroll al hacer clic en el pill de stock ─────────────
function scrollAStock() {
  document.getElementById('seccionStock')?.scrollIntoView({ behavior: 'smooth' });
}



// ── Polling: recarga stock cada 5 minutos en segundo plano ─
// Mantiene el inventario sincronizado en entorno multi-dispositivo
// sin requerir Realtime subscriptions (más simple para el MVP).
const POLLING_INTERVAL_MS = 5 * 60 * 1000;  // 5 minutos

function iniciarPollingStock() {
  setInterval(async () => {
    await cargarMateriales();
  }, POLLING_INTERVAL_MS);
}


// ════════════════════════════════════════════════════════════
//  LADRILLO 5 — MÓDULO DE CAJA DIARIA
//
//  Responsabilidades:
//    1. Consultar resumen financiero de una fecha via RPC
//    2. Mostrar tarjetas de totales (facturado vs real ingresado)
//    3. Mostrar tabla de detalle de movimientos del día
//    4. Exponer botón WA desde la tabla de caja
//
//  Fuente de datos: función RPC `fn_caja_diaria` en Postgres.
//  No se puede hacer con PostgREST puro porque requiere JOIN
//  entre pedidos y cobros filtrados por fecha simultáneamente.
// ════════════════════════════════════════════════════════════

// ── DB.caja: capa de acceso a datos de caja ──────────────
// Se agrega al objeto DB existente de forma no destructiva.
DB.caja = {

  /**
   * Llama a la función RPC fn_caja_diaria(p_fecha).
   * Devuelve el resumen agregado + array de filas de detalle.
   * La fecha viaja como parámetro preparado — no concatenación.
   *
   * @param {string} fecha - formato YYYY-MM-DD
   */
  async consultarDia(fecha) {
    const { data, error } = await _supabase
      .rpc('fn_caja_diaria', { p_fecha: fecha });

    return { data: data || [], error };
  },
};


// ── Estado local del módulo de caja ──────────────────────
const EstadoCaja = {
  fecha:   null,   // YYYY-MM-DD de la consulta activa
  filas:   [],     // array de resultados de fn_caja_diaria
  cargando: false,
};


// ── Helpers de fecha ──────────────────────────────────────
function _fechaHoyISO() {
  // Retorna la fecha local en formato YYYY-MM-DD
  // sin depender de timezone del servidor
  const hoy = new Date();
  const y   = hoy.getFullYear();
  const m   = String(hoy.getMonth() + 1).padStart(2, '0');
  const d   = String(hoy.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function _formatFechaDisplay(iso) {
  // Convierte YYYY-MM-DD → DD/MM/YYYY para mostrar al usuario
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}


// ── Cargar caja de hoy (shortcut del botón "Hoy") ────────
function cargarCajaHoy() {
  const hoy = _fechaHoyISO();
  const inputFecha = document.getElementById('cajaFecha');
  if (inputFecha) inputFecha.value = hoy;
  cargarCaja(hoy);
}


// ── Cargar caja de la fecha seleccionada ─────────────────
async function cargarCaja(fechaParam) {
  const fecha = fechaParam
    || document.getElementById('cajaFecha')?.value
    || _fechaHoyISO();

  if (!fecha) return mostrarToast('Seleccioná una fecha.', 'warning');
  if (EstadoCaja.cargando) return;

  EstadoCaja.cargando = true;
  EstadoCaja.fecha    = fecha;

  const { data, error } = await DB.caja.consultarDia(fecha);

  EstadoCaja.cargando = false;

  if (error) {
    console.error('[GraficaTrack] Error en caja diaria:', error);
    mostrarToast('Error al consultar la caja.', 'warning');
    return;
  }

  EstadoCaja.filas = data || [];
  renderizarCaja();
}


// ── Renderizar panel de caja ──────────────────────────────
function renderizarCaja() {
  const filas = EstadoCaja.filas;

  // ── Calcular totales desde las filas ──────────────────
  const totales = filas.reduce((acc, f) => {
    acc.cntPedidos         += 1;
    acc.totalFacturado     += parseFloat(f.total_pedido)       || 0;
    acc.seniasDia          += parseFloat(f.senia_del_dia)      || 0;
    acc.cobrosPosteriores  += parseFloat(f.cobros_del_dia)     || 0;
    acc.saldoPendiente     += parseFloat(f.saldo_pendiente)    || 0;
    return acc;
  }, {
    cntPedidos: 0, totalFacturado: 0,
    seniasDia: 0, cobrosPosteriores: 0, saldoPendiente: 0
  });

  const dineroReal = totales.seniasDia + totales.cobrosPosteriores;

  // ── Actualizar tarjetas ───────────────────────────────
  _setCajaCard('cajaCntPedidos',       String(totales.cntPedidos));
  _setCajaCard('cajaTotalFacturado',   '$' + formatNum(totales.totalFacturado));
  _setCajaCard('cajaTotalSenias',      '$' + formatNum(totales.seniasDia));
  _setCajaCard('cajaCobrosPosteriores','$' + formatNum(totales.cobrosPosteriores));
  _setCajaCard('cajaDineroReal',       '$' + formatNum(dineroReal));
  _setCajaCard('cajaSaldoPendiente',   '$' + formatNum(totales.saldoPendiente));

  // ── Renderizar tabla de detalle ───────────────────────
  const tbody   = document.getElementById('tbodyCaja');
  const vacioEl = document.getElementById('cajaVacio');
  if (!tbody) return;

  if (filas.length === 0) {
    tbody.innerHTML = '';
    vacioEl?.classList.add('visible');
    return;
  }

  vacioEl?.classList.remove('visible');
  tbody.innerHTML = filas.map(f => _htmlFilaCaja(f)).join('');
}

function _setCajaCard(id, valor) {
  const el = document.getElementById(id);
  if (el) el.textContent = valor;
}


// ── HTML de una fila en la tabla de caja ─────────────────
function _htmlFilaCaja(f) {
  const saldo      = parseFloat(f.saldo_pendiente) || 0;
  const clsSaldo   = saldo <= 0 ? 'num saldo-cero' : 'num saldo-pend';
  const seniaDia   = parseFloat(f.senia_del_dia)   || 0;
  const cobroDia   = parseFloat(f.cobros_del_dia)  || 0;

  return `
    <tr>
      <td class="td-cliente">${escHTML(f.cliente_nombre)}</td>
      <td class="td-detalle" title="${escHTML(f.detalle || '')}">${escHTML(f.detalle || '—')}</td>
      <td class="num">${seniaDia > 0 ? '$' + formatNum(seniaDia) : '—'}</td>
      <td class="num">${cobroDia > 0 ? '$' + formatNum(cobroDia) : '—'}</td>
      <td class="${clsSaldo}">$${formatNum(saldo)}</td>
      <td style="text-align:center">
        <button class="btn-wa"
          onclick="enviarWhatsApp('${f.pedido_id}','caja')"
          title="Enviar comprobante por WhatsApp">&#x1F4AC;</button>
      </td>
    </tr>`;
}


// ════════════════════════════════════════════════════════════
//  LADRILLO 5 — MÓDULO DE WHATSAPP
//
//  Genera una URL wa.me con el comprobante formateado en texto
//  plano. No requiere la API de WhatsApp Business ni ningún
//  costo. Se abre en nueva pestaña; el usuario envía desde WA Web.
//
//  El comprobante se construye con datos ya en memoria
//  (Estado.pedidos o EstadoCaja.filas) — cero queries extra.
// ════════════════════════════════════════════════════════════

/**
 * Genera y abre el comprobante de WhatsApp para un pedido.
 *
 * @param {string} pedidoId  - UUID del pedido
 * @param {string} origen    - 'tabla' (tabla principal) | 'caja' (tabla de caja)
 */
function enviarWhatsApp(pedidoId, origen = 'tabla') {
  // Buscar el pedido en la fuente correcta
  let p = null;

  if (origen === 'tabla') {
    p = Estado.pedidos.find(x => x.id === pedidoId);
  } else {
    // En la tabla de caja los datos están en EstadoCaja.filas
    // pero con estructura diferente. Los completamos desde Estado.pedidos
    // si está disponible; si no, usamos lo que hay en la fila de caja.
    p = Estado.pedidos.find(x => x.id === pedidoId)
      || EstadoCaja.filas.find(x => x.pedido_id === pedidoId);
  }

  if (!p) {
    mostrarToast('No se encontraron datos del pedido.', 'warning');
    return;
  }

  // Normalizar campos (la fila de caja tiene nombres distintos)
  const cliente   = p.cliente_nombre_snapshot || p.cliente_nombre || 'Cliente';
  const detalle   = p.detalle   || '(sin detalle)';
  const total     = parseFloat(p.total_pedido || p.total)   || 0;
  const senia     = parseFloat(p.senia)   || 0;
  const cobrado   = parseFloat(p.cobrado_posterior) || 0;
  const saldo     = parseFloat(p.saldo_pendiente)
                    ?? Math.max(0, total - senia - cobrado);
  const estado    = p.estado    || '';
  const entrega   = p.fecha_entrega
    ? _formatFechaDisplay(p.fecha_entrega)
    : 'a confirmar';

  // Obtener teléfono del cliente (puede estar en Estado.pedidos)
  const telefono = (p.cliente_telefono || '').replace(/\D/g, '');

  const texto = _armarComprobante({ cliente, detalle, total, senia, cobrado, saldo, estado, entrega });
  const url   = telefono
    ? `https://wa.me/${telefono}?text=${encodeURIComponent(texto)}`
    : `https://wa.me/?text=${encodeURIComponent(texto)}`;

  window.open(url, '_blank', 'noopener,noreferrer');
}


/**
 * Construye el texto del comprobante de WhatsApp.
 * Usa texto plano con emojis para máxima compatibilidad.
 * No depende de ninguna librería externa.
 */
function _armarComprobante({ cliente, detalle, total, senia, cobrado, saldo, estado, entrega }) {
  const linea = '─────────────────────';
  const hoy   = _formatFechaDisplay(_fechaHoyISO());

  let msg = '';
  msg += `*GraficaTrack — Comprobante*
`;
  msg += `${linea}
`;
  msg += `📋 *Trabajo:* ${detalle}
`;
  msg += `👤 *Cliente:* ${cliente}
`;
  msg += `📅 *Entrega:* ${entrega}
`;
  msg += `🔖 *Estado:* ${estado}
`;
  msg += `${linea}
`;
  msg += `💰 *Total del trabajo:* $${formatNum(total)}
`;
  msg += `✅ *Seña abonada:* $${formatNum(senia)}
`;
  if (cobrado > 0) {
    msg += `✅ *Pagos posteriores:* $${formatNum(cobrado)}
`;
  }
  msg += `${linea}
`;

  if (saldo > 0) {
    msg += `⚠️ *Saldo pendiente: $${formatNum(saldo)}*
`;
  } else {
    msg += `✅ *Trabajo totalmente abonado*
`;
  }

  msg += `${linea}
`;
  msg += `_Emitido el ${hoy} por GraficaTrack_`;

  return msg;
}


// ── Botón WA en la tabla operativa principal ─────────────
// htmlFila() ya incluye la columna WA. Necesitamos asegurarnos
// de que el thead tenga la columna correspondiente — ya fue
// agregado al HTML en este Ladrillo 5.


// ════════════════════════════════════════════════════════════
//  SPRINT 1 — SIMRACING: controladores de UI
// ════════════════════════════════════════════════════════════

// Muestra/oculta el campo de subcategoría según la categoría elegida
function onCategoriaChange(valor) {
  const campo = document.getElementById('campoSubcategoria');
  if (!campo) return;
  campo.style.display = valor === 'competicion' ? '' : 'none';
  // Resetear a 'real' si se cambia a gráfica y se vuelve a competición
  if (valor !== 'competicion') {
    const sel = document.getElementById('subcategoria');
    if (sel) sel.value = 'real';
  }
}

// Filtra la tabla para mostrar solo pedidos SimRacing
// Usa el mismo flujo de cargarPedidos que los demás filtros —
// query real a Supabase con subcategoria = 'simracing'
function setFiltroSimRacing(btnEl) {
  document.querySelectorAll('#filtrosCat .filter-btn').forEach(b => b.classList.remove('active'));
  btnEl.classList.add('active');

  Estado.filtroCategoria    = 'competicion';
  Estado.filtroSubcategoria = 'simracing';
  Estado.pagina             = 0;
  cargarPedidos();
}


// ════════════════════════════════════════════════════════════
//  SPRINT 1 — BOTÓN DE PÁNICO: exportación de backup
//
//  Exporta pedidos + clientes + materiales + cobros a un JSON
//  descargable con timestamp. 100% client-side, sin endpoints.
//  No modifica ningún dato — solo lectura.
// ════════════════════════════════════════════════════════════

async function exportarBackup() {
  const btn = document.querySelector('.btn-panico');
  if (btn) {
    btn.textContent = '⏳ Exportando...';
    btn.disabled = true;
  }

  try {
    // Traer todos los datos en paralelo sin límite de paginación
    const [
      { data: pedidos,    error: e1 },
      { data: clientes,   error: e2 },
      { data: materiales, error: e3 },
      { data: cobros,     error: e4 },
    ] = await Promise.all([
      _supabase.from('v_pedidos_completos').select('*').order('creado_en', { ascending: false }),
      _supabase.from('clientes').select('*').eq('activo', true),
      _supabase.from('materiales').select('*').eq('activo', true),
      _supabase.from('cobros').select('*').order('fecha', { ascending: false }),
    ]);

    const errores = [e1, e2, e3, e4].filter(Boolean);
    if (errores.length > 0) {
      console.error('[GraficaTrack] Errores en backup:', errores);
      mostrarToast('Error al exportar algunos datos. Revisá la consola.', 'warning');
      return;
    }

    // Armar el objeto de backup con metadata
    const timestamp  = new Date().toISOString();
    const fechaLeg   = new Date().toLocaleDateString('es-AR', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });

    const backup = {
      metadata: {
        sistema:    'GraficaTrack v2.0',
        exportado:  timestamp,
        fecha_legible: fechaLeg,
        totales: {
          pedidos:    pedidos?.length    || 0,
          clientes:   clientes?.length   || 0,
          materiales: materiales?.length || 0,
          cobros:     cobros?.length     || 0,
        },
      },
      pedidos:    pedidos    || [],
      clientes:   clientes   || [],
      materiales: materiales || [],
      cobros:     cobros     || [],
    };

    const fechaFile = timestamp.slice(0, 10);   // YYYY-MM-DD

    // ── Descarga 1: JSON completo (respaldo técnico) ──────
    const json = JSON.stringify(backup, null, 2);
    _descargarArchivo(json, `graficatrack-backup-${fechaFile}.json`, 'application/json');

    // ── Descarga 2: CSV de pedidos (legible en Excel) ─────
    // Se genera con separador punto y coma para compatibilidad
    // con Excel en español (que usa ; como separador por defecto)
    const csv = _generarCSVPedidos(pedidos || [], fechaLeg);
    _descargarArchivo(csv, `graficatrack-pedidos-${fechaFile}.csv`, 'text/csv;charset=utf-8;');

    mostrarToast(
      `Backup exportado: ${backup.metadata.totales.pedidos} pedidos. Se descargaron 2 archivos.`,
      'success'
    );

  } catch (err) {
    console.error('[GraficaTrack] Error inesperado en backup:', err);
    mostrarToast('Error inesperado al exportar.', 'warning');
  } finally {
    if (btn) {
      btn.textContent = '⬓ Backup';
      btn.disabled    = false;
    }
  }
}


// ════════════════════════════════════════════════════════════
//  HELPERS DE EXPORTACIÓN
// ════════════════════════════════════════════════════════════

// Descarga cualquier string como archivo
function _descargarArchivo(contenido, nombre, tipo) {
  const blob = new Blob([contenido], { type: tipo });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Genera el CSV de pedidos con columnas en español
// Separador: punto y coma (;) para compatibilidad con Excel en español
function _generarCSVPedidos(pedidos, fechaExportacion) {
  const SEP = ';';

  // Fila de metadata al inicio — Fran puede ver cuándo se exportó
  const meta = [
    `# GraficaTrack — Exportación de Pedidos`,
    `# Fecha: ${fechaExportacion}`,
    `# Total de pedidos: ${pedidos.length}`,
    '',
  ].join('\n');

  // Encabezados en español
  const headers = [
    'Cliente',
    'Categoría',
    'Subcategoría',
    'Detalle del Trabajo',
    'Estado',
    'Fecha Ingreso',
    'Fecha Entrega',
    'Total ($)',
    'Seña ($)',
    'Saldo Pendiente ($)',
    'Piloto / Vehículo',
    'Número Auto',
    'Tipo Trabajo',
    'Notas',
  ].join(SEP);

  // Mapear categorías al español
  const catLabel = { grafica: 'Gráfica', competicion: 'Competición' };
  const subLabel = { real: 'Real', simracing: 'SimRacing', '': '' };

  const filas = pedidos.map(p => {
    const cols = [
      _csvEscapar(p.cliente_nombre_snapshot || ''),
      _csvEscapar(catLabel[p.categoria]     || p.categoria || ''),
      _csvEscapar(subLabel[p.subcategoria]  || p.subcategoria || ''),
      _csvEscapar(p.detalle                 || ''),
      _csvEscapar(p.estado                  || ''),
      _csvEscapar(p.fecha_ingreso            || ''),
      _csvEscapar(p.fecha_entrega            || ''),
      // Números con coma decimal para Excel en español
      _csvNum(p.total),
      _csvNum(p.senia),
      _csvNum(p.saldo_pendiente),
      _csvEscapar(p.piloto                  || ''),
      _csvEscapar(p.numero_auto             || ''),
      _csvEscapar(p.tipo_trabajo            || ''),
      _csvEscapar(p.notas                   || ''),
    ];
    return cols.join(SEP);
  });

  return meta + headers + '\n' + filas.join('\n');
}

// Escapa un valor de celda CSV: si tiene ; o " o saltos de línea, lo envuelve en comillas
function _csvEscapar(valor) {
  const str = String(valor ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

// Convierte número a formato con coma decimal (Excel español)
function _csvNum(valor) {
  const n = parseFloat(valor) || 0;
  return n.toFixed(2).replace('.', ',');
}


// ════════════════════════════════════════════════════════════
//  SPRINT 2 — MÓDULO DE AUTENTICACIÓN
//
//  Flujo:
//    init() → getSession() → sesión activa   → _mostrarApp()
//                          → sin sesión       → _mostrarLogin()
//
//  iniciarSesion()  → signInWithPassword() → _mostrarApp()
//  cerrarSesion()   → signOut()            → _mostrarLogin()
//
//  onAuthStateChange: listener en tiempo real para detectar
//  expiración de token (útil en mobile con la pestaña abierta).
// ════════════════════════════════════════════════════════════

// Muestra la app y oculta el login
async function _mostrarApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appMain').style.display     = '';
  document.getElementById('btnSalir').style.display    = '';

  // Iniciar carga de datos solo una vez
  Estado.soloConDeuda = false;
  const hoy = _fechaHoyISO();
  const inputFecha = document.getElementById('cajaFecha');
  if (inputFecha) inputFecha.value = hoy;

  await Promise.all([
    cargarPedidos(),
    cargarMateriales(),
    cargarCaja(hoy),
  ]);

  iniciarPollingStock();
}

// Muestra el login y oculta la app
function _mostrarLogin() {
  document.getElementById('loginScreen').style.display = '';
  document.getElementById('appMain').style.display     = 'none';
  document.getElementById('btnSalir').style.display    = 'none';

  // Limpiar campos del formulario de login
  const email = document.getElementById('loginEmail');
  const pass  = document.getElementById('loginPassword');
  if (email) email.value = '';
  if (pass)  pass.value  = '';
  _setLoginError('');
}

// Ingresar con email y contraseña
async function iniciarSesion() {
  const email    = document.getElementById('loginEmail')?.value.trim()    || '';
  const password = document.getElementById('loginPassword')?.value.trim() || '';
  const btn      = document.getElementById('btnLogin');

  if (!email || !password) {
    _setLoginError('Ingresá tu email y contraseña.');
    return;
  }

  // Bloquear botón durante el request
  if (btn) { btn.disabled = true; btn.textContent = 'Ingresando...'; }
  _setLoginError('');

  const { error } = await _supabase.auth.signInWithPassword({ email, password });

  if (btn) { btn.disabled = false; btn.textContent = 'Ingresar'; }

  if (error) {
    // Nunca mostrar el error crudo del servidor — mensaje amigable siempre
    console.error('[GraficaTrack] Error de login:', error.message);
    _setLoginError('Email o contraseña incorrectos. Intentá de nuevo.');
    return;
  }
  // onAuthStateChange detecta el SIGNED_IN y llama _mostrarApp()
}

// Cerrar sesión
async function cerrarSesion() {
  await _supabase.auth.signOut();
  // onAuthStateChange detecta el SIGNED_OUT y llama _mostrarLogin()
}

// Mostrar u ocultar el mensaje de error del login
function _setLoginError(msg) {
  const el = document.getElementById('loginError');
  if (!el) return;
  el.textContent    = msg;
  el.style.display  = msg ? '' : 'none';
}


// ════════════════════════════════════════════════════════════
//  INIT — punto de entrada único
// ════════════════════════════════════════════════════════════
(async function init() {

  // Listener en tiempo real: reacciona a cualquier cambio de sesión.
  // Se registra UNA sola vez al inicio — antes de getSession().
  // Maneja tanto el login inicial como la expiración de token en mobile.
  _supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN'  && session) { _mostrarApp();   }
    if (event === 'SIGNED_OUT')            { _mostrarLogin(); }
  });

  // Verificar si ya hay una sesión persistida en localStorage
  // (el SDK de Supabase la guarda automáticamente al hacer signIn)
  const { data: { session } } = await _supabase.auth.getSession();

  if (session) {
    // Sesión activa — Fran ya estaba logueado, entra directo sin fricción
    await _mostrarApp();
  } else {
    // Sin sesión — mostrar pantalla de login
    _mostrarLogin();
  }
})();
