/**
 * @fileoverview Registro y edición de una novedad en página completa; guarda en el servidor.
 * Una novedad tiene datos generales y uno o varios grupos (cada uno con su tipo, servicios y personal).
 */
(function () {
  const form = document.getElementById('form-novedad');
  if (!form || !window.Datos) return;
  const H = window.Datos, { D, escapar: e, icon } = H;
  // Atajo: elemento por id.
  const $ = (id) => document.getElementById(id);
  /** modo = 'crear' | 'editar' (data-modo del formulario); idBase = id de la novedad que se edita (null al crear). */
  const modo = form.dataset.modo, idBase = Number(form.dataset.base) || null;
  /** ¿El usuario es coordinador? Entonces solo ve y puede elegir las zonas específicas de su zona. */
  const esCoord = D.usuario.rol === 'Coordinador';
  /** Novedad original cuando se edita (null al crear). */
  const base = idBase ? H.novedades.find((n) => n.id === idBase) : null;
  /** 1 MB en bytes: tamaño máximo por adjunto. */
  const MB1 = 1048576;

  /** Estado del formulario: grupos[], errores (mostrar marcas de error tras un intento de guardar) y enviando (evita doble envío). */
  const S = { grupos: [], errores: false, enviando: false };
  /** Retirados (solo llegan a quien puede registrar); la casilla se muestra si hay alguno. */
  const RETIRADOS = D.trabajadoresRetirados || [], conRetirados = RETIRADOS.length > 0;
  const esRetirado = (cod) => RETIRADOS.some((t) => t.cod === cod);
  const MARCA_RET = ' <span class="pill-ap pill-ap--back">Retirado</span>';
  /** Máximo de adjuntos por grupo (igual que el servidor). */
  const MAX_ARCH = 5; // adjuntos por grupo
  /**
   * Grupo vacío del formulario.
   * @param {string} [tipo=''] Tipo de novedad.
   * @returns {object} { tipo, servicios[códigos], ant[] (sale), nuevo[] (entra), pers[] (demás tipos), picker (lista abierta: 'ant'|'nuevo'|'pers'|null),
   *   archivos[File] nuevos, existentes[{id,nombre,tamano}] ya guardados }
   */
  const nuevoGrupo = (tipo = '') => ({ tipo, observacion: '', servicios: [], ant: [], nuevo: [], pers: [], bulkMin: true, picker: null, archivos: [], existentes: [], ligar: true, varios: false, retirados: false });
  /** Contador de identificadores de fila (uid): en «Cambio de personal» con valores ligados, quien entra apunta al uid de quien sale. */
  let uidN = 0;
  /**
   * Fila de personal nueva a partir del código del trabajador (nombre del catálogo). Valores por defecto: Jornal, cantidad 1.
   * Si el grupo tiene un solo servicio, la fila lo hereda.
   * @param {object} g Grupo.
   * @param {string} cod Código del trabajador.
   * @returns {{nombre:string,cod:string,servicio:string,cantidad:string,unidad:string,valor:string,comentario:string}}
   */
  const persona = (g, cod, serv) => ({ nombre: (D.trabajadores.find((t) => t.cod === cod) || RETIRADOS.find((t) => t.cod === cod) || {}).nombre || '', cod, servicio: serv || (g.servicios.length === 1 ? g.servicios[0] : ''), cantidad: '1', unidad: 'Jornal', valor: '', comentario: '', uid: ++uidN, vinculo: '' });
  /** Iniciales (hasta 2) de un nombre, para el avatar. */
  const iniciales = (n) => n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  /**
   * Valor en pesos escrito a mano -> número; NaN si no es válido. Entiende "84426.43", "84426,43", "1.234,50", "84,426.43" y "3.552".
   * Regla: si hay punto y coma, el último es el decimal; si hay un solo tipo de separador repetido, es de miles;
   * si hay uno solo, es de miles únicamente cuando lo siguen exactamente 3 dígitos y lo preceden 1 a 3 (3.552 = 3552); si no, es decimal.
   * @param {string|number} v
   * @returns {number}
   */
  const num = (v) => {
    let t = String(v ?? '').trim();
    if (!/^\d[\d.,]*$/.test(t)) return NaN;
    const ult = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
    if (ult === -1) return Number(t);
    const sep = t[ult], otro = sep === '.' ? ',' : '.';
    if (t.includes(otro)) { t = t.split(otro).join('').replace(sep, '.'); }
    else if ((t.match(sep === '.' ? /\./g : /,/g) || []).length > 1) { t = t.split(sep).join(''); }
    else if (/^\d{1,3}[.,]\d{3}$/.test(t)) { t = t.replace(sep, ''); }
    else t = t.replace(sep, '.');
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  };
  /**
   * Formato de miles al escribir un valor en pesos: puntos para los miles y coma para los decimales (máx. 2). 1320860 -> '1.320.860'; '79843,5' -> '79.843,5'.
   * Solo cambia cómo se ve: num() lee este mismo texto sin ambigüedad (los decimales nunca llevan 3 dígitos).
   * @param {string} crudo Texto escrito (los puntos se toman como miles; solo la primera coma es decimal).
   * @returns {string}
   */
  const formatoValor = (crudo) => {
    const [ent, ...r] = String(crudo).replace(/[^\d,]/g, '').split(',');
    const a = ent.replace(/^0+(?=\d)/, '').slice(0, 12).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return r.length ? `${a || '0'},${r.join('').slice(0, 2)}` : a;
  };
  /** Valor guardado o cargado (p. ej. '87318,5' o 87318.5) -> texto con miles para mostrarlo en el campo; si no es un número válido, se deja como está. */
  const verValor = (v) => { const n = num(v); return Number.isFinite(n) ? formatoValor(String(n).replace('.', ',')) : String(v ?? ''); };
  /** Número guardado (p. ej. 87318.5) -> texto del formulario con coma decimal ('87318,5'), para que al editar no se reinterprete. */
  const textoNum = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
  /**
   * Modo «varios»: quien sale lleva el valor total y cada «entra» ligado a él su propio valor (no tienen que ser iguales); deben sumar el total.
   * @param {object} g Grupo. @param {object} sale Fila de quien sale.
   * @returns {{lig:object[], total:number, suma:number, falta:number, texto:string}} ligados, total, suma de lo repartido, lo que falta (negativo si se pasa) y un texto para mostrar.
   */
  const reparto = (g, sale) => {
    const lig = g.nuevo.filter((q) => q.vinculo && String(q.vinculo) === String(sale.uid)), total = num(sale.valor) || 0;
    const suma = lig.reduce((t, q) => t + Math.round((num(q.valor) || 0) * 100), 0) / 100, falta = Math.round((total - suma) * 100) / 100;
    const texto = !(total > 0) ? 'Escribe el valor total' : falta === 0 ? `Repartido ${H.fmtCOP(suma)} de ${H.fmtCOP(total)} ✓` : falta > 0 ? `Repartido ${H.fmtCOP(suma)} de ${H.fmtCOP(total)} · faltan ${H.fmtCOP(falta)}` : `Repartido ${H.fmtCOP(suma)} de ${H.fmtCOP(total)} · se pasa por ${H.fmtCOP(-falta)}`;
    return { lig, total, suma, falta, texto };
  };
  /**
   * Cantidad de unidades de pago: admite decimales (hasta 4) con punto o coma como separador decimal (2.5 y 2,5 valen 2,5; no hay separador de miles).
   * @param {string|number} v
   * @returns {number} NaN si no es un número válido o tiene más de 4 decimales.
   */
  const numCant = (v) => {
    const t = String(v ?? '').trim().replace(',', '.');
    if (!/^\d+(\.\d{1,4})?$/.test(t)) return NaN;
    return Number(t);
  };
  /** Texto de ayuda bajo el tipo de novedad, según el tipo elegido. */
  const EJEMPLOS = {
    '': 'Elige el tipo de novedad de este grupo.',
    cambio: 'Ejemplo: reemplazar a 3 trabajadores por otros 3 en la misma operación.',
    faltante: 'Ejemplo: pagar un jornal que no se reportó a dos trabajadores del servicio.',
    sobrante: 'Ejemplo: descontar un pago de más hecho a un trabajador.',
    cambio_valor: 'Ejemplo: cambiar la tarifa de pago de un mismo servicio para uno o varios trabajadores.',
    pagar_valor: 'Ejemplo: registrar a los trabajadores que tienen pagos pendientes por pagar.',
    servicios_pagar: 'Ejemplo: registrar los servicios que están pendientes por pagar a los trabajadores.',
  };

  // ── Datos generales ──
  // Zonas visibles en el selector de zona específica (el coordinador solo la suya).
  const zonas = Object.keys(D.zonas).filter((z) => !esCoord || z === D.usuario.zona);
  form.subzona.innerHTML = '<option value="">Selecciona la zona</option>' + zonas.flatMap((z) => D.zonas[z]).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })).map((s) => `<option>${e(s)}</option>`).join('');
  /**
   * Lista de coordinadores activos (en edición, también el de la novedad aunque esté inactivo).
   * Rellena el selector con los coordinadores activos (al editar, también el de la novedad aunque esté inactivo) conservando la selección.
   */
  function opcionesCoordinador() {
    const previo = form.coordinador.value;
    form.coordinador.innerHTML = '<option value="">Selecciona</option>' + D.coordinadores.filter((c) => c.activo || (base && c.id === base.coordinadorId)).map((c) => `<option value="${c.id}">${e(c.nombre)}</option>`).join('');
    form.coordinador.value = previo;
  }
  opcionesCoordinador();
  /**
   * Si quien registra es un coordinador de la lista, el campo se completa con su nombre.
   * Si quien registra figura en la lista de coordinadores, ese campo se completa con su nombre.
   */
  const yo = D.coordinadores.find((c) => c.activo && c.nombre.toLowerCase() === D.usuario.nombre.toLowerCase());
  if (esCoord && yo) form.coordinador.value = String(yo.id);

  /**
   * Un año ISO tiene 53 semanas si empieza en jueves (o en miércoles siendo bisiesto); si no, 52.
   *
   * Semanas ISO que tiene un año: 53 si empieza en jueves (o en miércoles siendo bisiesto); si no, 52.
   * @param {number} a Año.
   * @returns {52|53}
   */
  const semanasDelAnio = (a) => { const d = new Date(Date.UTC(a, 0, 1)).getUTCDay(), bis = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0; return d === 4 || (bis && d === 3) ? 53 : 52; };
  /** Rellena el selector de semana con las semanas del año de la fecha elegida y selecciona la de esa fecha. */
  function opcionesSemana() {
    const f = form.fecha.value ? H.aFecha(form.fecha.value) : H.ahora(), anio = H.semanaISO(f).anio, d = (x) => `${x.slice(8)}/${x.slice(5, 7)}`;
    form.semana.innerHTML = Array.from({ length: semanasDelAnio(anio) }, (_, i) => { const [a, b] = H.rangoSemana(anio, i + 1); return `<option value="${i + 1}" data-ini="${a}">${i + 1} (${d(a)} - ${d(b)})</option>`; }).join('');
    form.semana.value = String(H.semanaISO(f).semana);
  }
  /** Cambiar la fecha recalcula las semanas; elegir una semana pone la fecha en su lunes (si la fecha no estaba ya en esa semana). */
  form.fecha.addEventListener('input', () => { if (form.fecha.value) opcionesSemana(); });
  form.semana.addEventListener('change', () => {
    const o = form.semana.selectedOptions[0], actual = form.fecha.value && H.semanaISO(H.aFecha(form.fecha.value)).semana === Number(form.semana.value);
    if (!actual) form.fecha.value = o.dataset.ini;
    form.fecha.closest('[data-campo]').classList.remove('has-error');
  });

  // ── Grupos ──
  // ── Grupos: contenedor donde se pintan todos los grupos ──
  const cont = $('grupos');
  /** Tipos que el usuario puede elegir: los que tiene permiso de registrar, más los de la novedad que edita. */
  const tiposDisponibles = () => {
    const extra = base ? base.tipos : [];
    return Object.keys(H.TIPOS).filter((t) => H.tiposRegistrables().includes(t) || extra.includes(t));
  };
  /** Todas las filas de personal del grupo (sale + entra + demás tipos). */
  const todas = (g) => [...g.ant, ...g.nuevo, ...g.pers];
  /** Códigos de trabajador ya usados en el grupo (no se vuelven a ofrecer). En «Servicios a pagar» se pueden repetir. */
  /** Servicios del grupo en los que el trabajador ya está (en cambio de personal puede estar en varios; '' = fila sin servicio elegido). */
  const serviciosDe = (g, cod) => new Set(todas(g).filter((p) => p.cod === cod).map((p) => p.servicio || ''));
  /** ¿Cambio de personal en un grupo con varios servicios? Ahí un trabajador se puede asignar a más de un servicio a la vez. */
  const variosServ = (g) => g.tipo !== 'servicios_pagar' && g.servicios.length > 1;
  /**
   * Trabajadores que el buscador de la lista `k` ya no ofrece. En cambio de personal con varios servicios, un trabajador puede salir de un servicio y
   * entrar a otro, así que NO se oculta por estar en la otra lista: solo si ya cubre todos los servicios del grupo o si ya tiene una fila sin servicio en esta misma lista.
   * @param {object} g Grupo.
   * @param {'ant'|'nuevo'|'pers'} [k] Lista abierta.
   * @returns {Set<string>} Códigos ocultos.
   */
  const usados = (g, k) => {
    if (porTrab(g)) return new Set();
    if (variosServ(g)) {
      return new Set(todas(g).map((p) => p.cod).filter((c) => g.servicios.every((sv) => serviciosDe(g, c).has(sv)) || (k && g[k].some((p) => p.cod === c && !p.servicio))));
    }
    return new Set(todas(g).map((p) => p.cod));
  };
  /**
   * «Servicios a pagar»: el servicio se elige en cada trabajador (de todo el catálogo), sin unidad de pago ni cantidad.
   * ¿El grupo tiene al menos un adjunto (nuevo o ya guardado)? Sin adjunto se exige al menos un trabajador; no hay tope de trabajadores.
   */
  const hayAdj = (g) => g.existentes.length + g.archivos.length > 0;
  /** ¿El servicio se elige por trabajador? Solo en «Servicios a pagar». */
  const porTrab = (g) => g.tipo === 'servicios_pagar';
  /** ¿Las filas necesitan columna de servicio? Si es por trabajador o el grupo tiene más de un servicio. */
  const multi = (g) => porTrab(g) || g.servicios.length > 1;
  /** 'código · nombre' del servicio ('' si no hay). */
  const etiquetaServ = (id) => (id ? `${id} · ${H.nombreServicio(id)}` : '');
  /** <option> de servicios para una fila: en «Servicios a pagar» todo el catálogo; en los demás, solo los servicios del grupo. */
  const opcionesServ = (g, actual) => (porTrab(g) ? D.servicios.map((x) => x.id) : g.servicios).map((id) => `<option value="${e(id)}" ${id === actual ? 'selected' : ''}>${e(id)}${porTrab(g) ? ` · ${e(H.nombreServicio(id))}` : ''}</option>`).join('');

  /**
   * Errores de una fila de personal (solo se reportan tras un intento de guardar).
   * @param {object} g Grupo.
   * @param {object} p Fila.
   * @param {string} k Lista a la que pertenece ('ant'|'nuevo'|'pers').
   * @returns {{servicio: (true|undefined),cantidad: (true|undefined),valor: (true|undefined)}} Campos inválidos: servicio sin elegir, cantidad ≤ 0 (salvo «No aplica») o valor ≤ 0.
   */
  /**
   * Filas repetidas de un grupo: mismo trabajador y mismo servicio (en cambio de personal cuenta «sale» y «entra» juntos; en los demás tipos, el mismo trabajador).
   * Es la misma regla que aplica el servidor al guardar.
   * @param {object} g Grupo.
   * @returns {Set<string>} Claves 'lista|posición' de cada fila que choca con otra.
   */
  function duplicadas(g) {
    const grupos = new Map();
    [['ant', g.ant], ['nuevo', g.nuevo], ['pers', g.pers]].forEach(([k, l]) => l.forEach((p, i) => {
      const llave = `${p.cod}|${p.servicio || g.servicios[0] || ''}`;
      (grupos.get(llave) || grupos.set(llave, []).get(llave)).push(`${k}|${i}`);
    }));
    return new Set([...grupos.values()].filter((v) => v.length > 1).flat());
  }
  /**
   * Campos con error de una fila de trabajador según el tipo del grupo (solo se calcula tras intentar guardar).
   * @param {object} g Grupo.
   * @param {object} p Fila del trabajador.
   * @param {number} k Posición de la fila.
   * @returns {object} Campos inválidos (cantidad, valor, unidad, servicio).
   */
  function errFila(g, p, k) {
    const er = {};
    if (!S.errores) return er;
    if (multi(g) && !p.servicio) er.servicio = true;
    if (g.tipo !== 'cambio') {
      if (p.unidad !== 'No aplica' && !(numCant(p.cantidad) > 0)) er.cantidad = true;
      // En «Cambiar valor» el valor es opcional: solo es error si se escribió algo que no es un número mayor que 0.
      const opcional = g.tipo === 'cambio_valor' && !String(p.valor).trim();
      if (!opcional && !(num(p.valor) > 0)) er.valor = true;
      // Sin valor en pesos, «Cambiar valor» necesita una unidad de pago real (no «No aplica»): si no, la fila no diría nada.
      if (opcional && p.unidad === 'No aplica') er.unidad = true;
    } else if (g.ligar && ((!g.varios && k === 'nuevo' && p.vinculo) || (g.varios && ((k === 'ant' && g.nuevo.some((q) => String(q.vinculo) === String(p.uid))) || (k === 'nuevo' && p.vinculo)))) && !(num(p.valor) > 0)) er.valor = true; // el valor va en quien entra; en modo «varios», en quien sale (total) y en cada «entra» ligado (su parte)
    return er;
  }
  /**
   * Tabla de personal de una lista del grupo. Cambio de personal: solo trabajador (y servicio si hay varios).
   * Demás tipos: servicio, unidad de pago, cantidad, valor y una segunda fila con el comentario.
   * @param {object} g Grupo.
   * @param {'ant'|'nuevo'|'pers'} k Lista a pintar.
   * @returns {string} HTML.
   */
  function tabla(g, k) {
    const filas = g[k], t = g.tipo, dups = S.errores ? duplicadas(g) : new Set();
    if (!filas.length) return '<p class="panel-vacio">Aún no hay personal. Búscalo en el campo de arriba.</p>';
    const saldo = t !== 'cambio', lig = t === 'cambio' && g.ligar;
    /**
     * Cambio de personal con valores ligados: quien entra elige con quién se liga (de los que salen) y escribe el valor; quien sale muestra, en negativo,
     * el mismo valor de la persona con la que está ligado (solo lectura).
     */
    const celdasLiga = (p) => {
      if (g.varios) { // un «sale» cubre a varios «entra»: el valor total va en quien sale y a cada «entra» le toca su parte
        if (k === 'ant') {
          const lg = g.nuevo.filter((q) => q.vinculo && String(q.vinculo) === String(p.uid)), er = errFila(g, p, k);
          return `<td data-lbl="Ligado con">${lg.length ? `${lg.map((q) => e(q.nombre)).join(', ')}<small data-resto="${p.uid}" style="display:block">${e(reparto(g, p).texto)}</small>` : '—'}</td>
          <td data-lbl="Valor total (COP)"><input class="in-sm in-num ${er.valor ? 'err' : ''}" data-f="valor" inputmode="decimal" aria-label="Valor total en pesos" value="${e(verValor(p.valor))}" ${lg.length ? 'placeholder="Total"' : 'disabled placeholder="—"'}></td>`;
        }
        const er = errFila(g, p, k);
        const ops = g.ant.map((s) => `<option value="${s.uid}" ${String(s.uid) === String(p.vinculo) ? 'selected' : ''}>${e(s.nombre)}${multi(g) && s.servicio ? ` · ${e(s.servicio)}` : ''}</option>`).join('');
        return `<td data-lbl="Ligar con"><select class="in-sm" data-f="vinculo" aria-label="Ligar con quien sale"><option value="">Sin ligar</option>${ops}</select></td>
        <td data-lbl="Valor (COP)"><input class="in-sm in-num ${er.valor ? 'err' : ''}" data-f="valor" inputmode="decimal" aria-label="Valor de este trabajador en pesos" value="${e(verValor(p.valor))}" ${p.vinculo ? 'placeholder="0"' : 'disabled placeholder="—"'}></td>`;
      }
      if (k === 'nuevo') {
        const tomados = new Set(g.nuevo.filter((q) => q !== p && q.vinculo).map((q) => String(q.vinculo)));
        const ops = g.ant.filter((s) => !tomados.has(String(s.uid)) || String(s.uid) === String(p.vinculo))
          .map((s) => `<option value="${s.uid}" ${String(s.uid) === String(p.vinculo) ? 'selected' : ''}>${e(s.nombre)}${multi(g) && s.servicio ? ` · ${e(s.servicio)}` : ''}</option>`).join('');
        const er = errFila(g, p, k);
        return `<td data-lbl="Ligar con"><select class="in-sm" data-f="vinculo" aria-label="Ligar con quien sale"><option value="">Sin ligar</option>${ops}</select></td>
        <td data-lbl="Valor (COP)"><input class="in-sm in-num ${er.valor ? 'err' : ''}" data-f="valor" inputmode="decimal" aria-label="Valor en pesos" value="${e(verValor(p.valor))}" ${p.vinculo ? 'placeholder="0"' : 'disabled placeholder="—"'}></td>`;
      }
      const otro = g.nuevo.find((q) => q.vinculo && String(q.vinculo) === String(p.uid));
      return `<td data-lbl="Ligado con">${otro ? e(otro.nombre) : '—'}</td><td data-lbl="Valor (COP)" data-valvinculo="${p.uid}">${otro && num(otro.valor) > 0 ? `−${H.fmtCOP(num(otro.valor))}` : '—'}</td>`;
    };
    return `<div class="tabla-wrap tabla-wrap--plana"><table class="tabla tabla--personal"><thead><tr><th>#</th><th>Trabajador</th>${multi(g) ? '<th>Servicio</th>' : ''}${saldo ? '<th>Unidad de pago</th><th>Cantidad</th><th>Valor (COP)</th>' : ''}${lig ? `<th>${k === 'nuevo' ? 'Ligar con' : 'Ligado con'}</th><th>${g.varios && k === 'ant' ? 'Valor total (COP)' : 'Valor (COP)'}</th>` : ''}<th></th></tr></thead><tbody>${
      filas.map((p, i) => { const er = errFila(g, p, k), dup = dups.has(`${k}|${i}`); if (dup && multi(g)) er.servicio = true; return `<tr class="${saldo ? 'fila-p' : ''}${dup ? ' fila-dup' : ''}" data-k="${k}" data-i="${i}"${dup ? ' aria-invalid="true"' : ''}><td>${i + 1}</td>
        <td><div class="persona persona--sm"><span class="avatar avatar--sm avatar--${k}">${e(iniciales(p.nombre))}</span><span class="persona-txt">${e(p.nombre)}<small>${e(p.cod)}${esRetirado(p.cod) ? MARCA_RET : ''}</small>${dup ? `<em class="dup-msg" role="alert">${'Repetido: mismo trabajador y mismo servicio'}</em>` : ''}</span></div></td>
        ${multi(g) ? (porTrab(g)
          ? `<td data-lbl="Servicio"><div class="svc-busca"><input class="in-sm ${er.servicio ? 'err' : ''}" data-svc-q type="text" autocomplete="off" role="combobox" aria-expanded="false" aria-label="Servicio de ${e(p.nombre)}" placeholder="Buscar por código o nombre" value="${e(etiquetaServ(p.servicio))}"><ul class="sugerencias svc-sug" data-svc-sug role="listbox" hidden></ul></div></td>`
          : `<td data-lbl="Servicio"><select class="in-sm ${er.servicio ? 'err' : ''}" data-f="servicio"><option value="">Elige</option>${opcionesServ(g, p.servicio)}</select></td>`) : ''}
        ${saldo ? `<td data-lbl="Unidad"><select class="in-sm ${er.unidad ? 'err' : ''}" data-f="unidad" aria-label="Unidad de pago"${er.unidad ? ' aria-invalid="true"' : ''}>${D.unidades.map((u) => `<option ${u === p.unidad ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
          <td data-lbl="Cantidad"><input class="in-sm in-num ${er.cantidad ? 'err' : ''}" data-f="cantidad" inputmode="decimal" aria-label="Cantidad" value="${p.unidad === 'No aplica' ? '' : e(p.cantidad)}" ${p.unidad === 'No aplica' ? 'disabled placeholder="—"' : 'placeholder="Ej. 1,5"'}></td>` : ''}
        ${saldo ? `<td data-lbl="Valor (COP)"><input class="in-sm in-num ${er.valor ? 'err' : ''}" data-f="valor" inputmode="decimal" aria-label="Valor en pesos" value="${e(verValor(p.valor))}" placeholder="${g.tipo === 'cambio_valor' ? 'Opcional' : '0'}"></td>` : ''}
        ${lig ? celdasLiga(p) : ''}
        <td class="col-x"><button type="button" class="x-btn" data-quitar-p aria-label="Quitar a ${e(p.nombre)}">${icon('x')}</button></td></tr>
        <tr class="fila-coment${dup ? ' fila-dup' : ''}" data-k="${k}" data-i="${i}"><td></td><td colspan="${saldo ? (multi(g) ? 5 : 4) : (multi(g) ? 2 : 1) + (lig ? 2 : 0)}"><input class="in-sm in-coment" data-f="comentario" maxlength="200" aria-label="Comentario de ${e(p.nombre)}" value="${e(p.comentario)}" placeholder="Comentario (opcional): motivo o detalle"></td><td></td></tr>`; }).join('')}</tbody></table></div>`;
  }
  /**
   * Resultados del buscador de trabajadores: hasta 7 que coincidan por nombre, código o cédula y no estén ya en el grupo.
   * Si Cargoplanner no está conectado lo indica en vez de «Sin resultados».
   * @param {object} g
   * @param {string} q Texto buscado.
   * @returns {string} HTML de <li>.
   */
  function listaPicker(g, q, k) {
    const u = usados(g, k), qq = q.trim().toLowerCase();
    const todos = (g.retirados ? [...RETIRADOS, ...D.trabajadores] : D.trabajadores).filter((t) => !u.has(t.cod) && (!qq || t.nombre.toLowerCase().includes(qq) || t.cod.toLowerCase().includes(qq) || (t.cedula || '').includes(qq))), r = todos.slice(0, 60);
    const resto = todos.length > r.length ? `<li class="sin-res">Mostrando ${r.length} de ${todos.length}. Escribe para filtrar.</li>` : '';
    return r.length ? r.map((t) => `<li><button type="button" data-elegir="${e(t.cod)}"><span class="avatar avatar--sm">${e(iniciales(t.nombre))}</span><span>${e(t.nombre)}<small>${e(t.cod)}${esRetirado(t.cod) ? MARCA_RET : ''}</small></span></button></li>`).join('') + resto
      : (D.cargoplannerConectado ? '<li class="sin-res">Sin resultados</li>' : '<li class="sin-res">Aún no hay conexión con Cargoplanner: no hay trabajadores para mostrar.</li>');
  }
  /**
   * En pantalla grande limita la altura de la lista de trabajadores al espacio que queda debajo del buscador (con un margen),
   * para que no se salga de la pantalla; entre 160 y 440 px (si queda poco espacio, desplaza la página lo justo). En celular no se toca (lo resuelve el CSS).
   * @param {HTMLElement} ul Lista de resultados.
   */
  const ajustarAltura = (ul) => {
    if (!window.matchMedia('(min-width: 641px)').matches) { ul.style.maxHeight = ''; return; }
    const libre = () => window.innerHeight - ul.getBoundingClientRect().top - 24;
    if (libre() < 300) window.scrollBy(0, 300 - libre()); // poco espacio debajo: sube la página lo justo para que la lista quepa
    ul.style.maxHeight = `${Math.round(Math.min(440, Math.max(160, libre())))}px`;
  };
  /** Desplegable de búsqueda de trabajadores, visible solo para la lista abierta (g.picker === k). */
  function pickerServ(g) {
    const sel = g.pickerServ || [];
    const min = g.servMin !== false; // por defecto minimizado; se recuerda por grupo
    return variosServ(g) ? `<div class="picker-serv${min ? ' picker-serv--min' : ''}"><p><button type="button" class="picker-serv-tit" data-pserv-toggle aria-expanded="${min ? 'false' : 'true'}" title="${min ? 'Expandir' : 'Minimizar'}">Asignar a estos servicios${sel.length ? ` <span class="picker-serv-n">(${sel.length})</span>` : ''}<span class="bulk-chev">${icon('chevdown')}</span></button><button type="button" class="enlace-mini" data-pserv-todos>${sel.length === g.servicios.length ? 'Ninguno' : 'Todos'}</button></p>${g.servicios.map((sv) => `<label><input type="checkbox" data-pserv value="${e(sv)}" ${sel.includes(sv) ? 'checked' : ''}> ${e(sv)} · ${e(H.nombreServicio(sv))}</label>`).join('')}<small>Si no marcas ninguno, eliges el servicio en cada fila.</small></div>` : '';
  }
  /**
   * HTML del buscador de trabajadores de un grupo (o de la lista que sale o entra en cambio de personal).
   * @param {object} g Grupo.
   * @param {string|number} k Identificador de la lista.
   * @returns {string}
   */
  function picker(g, k) {
    return `<div class="picker" data-pk="${k}"><div class="buscador"><svg class="icon buscador-icono"><use href="#i-search"/></svg><input type="search" data-picker-q placeholder="Buscar trabajador por nombre, código o cédula" data-ph-movil="Nombre, código o cédula" aria-label="Buscar trabajador" autocomplete="off"></div><ul data-picker-lista ${g.picker === k ? '' : 'hidden'}>${g.picker === k ? listaPicker(g, '', k) : ''}</ul></div>`;
  }
  /**
   * Barra «Asignar a varios»: define unidad, cantidad y valor una sola vez y los aplica a todos los trabajadores del grupo.
   * Los campos vacíos no se tocan, y cada fila se puede seguir editando a mano.
   * Solo aparece con 2 o más trabajadores en los tipos de saldos (todos menos cambio de personal).
   * @param {object} g
   * @returns {string} HTML.
   */
  const barraMasiva = (g) => (g.tipo === 'cambio' || g.pers.length < 2 ? '' : `<div class="bulk${g.bulkMin ? ' bulk--min' : ''}" data-bulk>
      <button type="button" class="bulk-tit" data-bulk-toggle aria-expanded="${g.bulkMin ? 'false' : 'true'}" title="${g.bulkMin ? 'Expandir' : 'Minimizar'}">${icon('users')} Asignar a los ${g.pers.length} trabajadores<span class="bulk-chev">${icon('chevdown')}</span></button>
      <label>Unidad<select class="in-sm" data-b="unidad"><option value="">— no cambiar —</option>${D.unidades.map((u) => `<option>${u}</option>`).join('')}</select></label>
      <label>Cantidad<input class="in-sm in-num" data-b="cantidad" inputmode="decimal" placeholder="Ej. 1,5"></label>
      <label>Valor (COP)<input class="in-sm in-num" data-b="valor" inputmode="decimal" placeholder="0"></label>
      <label class="bulk-solo"><input type="checkbox" data-b="vacios"> Solo a los que no tienen valor</label>
      <button type="button" class="btn btn-light btn-sm" data-bulk-aplicar>Aplicar a todos</button>
    </div>`);
  /** Panel con título, contador de trabajadores, botón Agregar y la tabla de una lista de personal. */
  const panel = (g, k, titulo, clase) =>
    `<div class="panel panel--${clase}"><header><span class="panel-ic">${icon('user')}</span><div style="flex:0 0 auto;margin-right:auto"><h3>${titulo} (${g[k].length})</h3>${conRetirados ? `<label style="display:flex;gap:6px;align-items:center;margin-top:4px;font-size:12px;white-space:nowrap"><input type="checkbox" style="width:auto" data-retirados ${g.retirados ? 'checked' : ''}> Incluir retirados</label>` : ''}</div>${picker(g, k)}
      ${g[k].length ? `<button type="button" class="btn btn-light btn-sm btn-quitar-todos" data-quitar-todos="${k}" title="Quitar a todos los trabajadores de esta lista" aria-label="Quitar a todos los trabajadores de esta lista">${icon('trash', 'btn-icon')}</button>` : ''}
      </header>${pickerServ(g)}${k === 'pers' ? barraMasiva(g) : ''}${tabla(g, k)}</div>`;

  /**
   * Bloque de personal de un grupo: dos paneles (sale/entra) en cambio de personal, o un panel con total en pesos en los demás tipos.
   * @param {object} g
   * @returns {string} HTML.
   */
  function personalHTML(g) {
    const t = g.tipo;
    if (!t) return '<p class="panel-vacio">Elige el tipo de novedad para registrar el personal de este grupo.</p>';
    if (t === 'cambio') {
      const opcionVarios = `<label class="ligar-opt" style="display:flex;gap:.5rem;align-items:flex-start;margin:0 0 .75rem"><input type="checkbox" data-varios ${g.varios ? 'checked' : ''}><span>Un trabajador que sale cubre a varios que entran <small>(pones el valor total en quien sale y a cada uno que entra le asignas su parte; deben sumar el total)</small></span></label>`;
      return `${opcionVarios}<div class="paneles">${panel(g, 'ant', 'Personal que sale', 'ant')}${panel(g, 'nuevo', 'Personal que entra', 'nuevo')}</div>`;
    }
    const total = g.pers.reduce((s, p) => s + (num(p.valor) || 0), 0);
    return `
      <div class="paneles paneles--uno">${panel(g, 'pers', H.ETQ[t].personal, t === 'sobrante' ? 'ant' : 'nuevo')}</div>
      <div class="total-linea"><span>${g.pers.length} trabajador${g.pers.length === 1 ? '' : 'es'}</span><strong>Total ${H.fmtCOP(total)}</strong></div>`;
  }
  /**
   * Selector de servicios del grupo (buscador con chips). En «Servicios a pagar», con trabajadores agregados no se muestra
   * porque el servicio va en cada fila.
   * @param {object} g
   * @returns {string} HTML.
   */
  function serviciosHTML(g) {
    if (porTrab(g) && g.pers.length) return '';
    return `<div class="field field--serv" data-campo="servicios">
      <span>Operación / Servicio <b class="req">*</b></span>
      <div class="serv-select"><div class="serv-caja"><span class="serv-chips">${g.servicios.map((id) => `<span class="serv-chip" title="${e(H.nombreServicio(id))}">${e(id)} · ${e(H.nombreServicio(id))}<button type="button" data-quitar-serv="${e(id)}" aria-label="Quitar servicio ${e(id)}">${icon('x')}</button></span>`).join('')}</span>
        <input type="text" data-serv-input placeholder="Busca por código o nombre del servicio" data-ph-movil="Código o nombre" role="combobox" aria-expanded="false" aria-autocomplete="list">${icon('search', 'serv-lupa')}</div>
        <ul class="sugerencias" data-serv-sug role="listbox" hidden></ul></div>
      <em class="field-error">Agrega al menos un servicio.</em></div>`;
  }
  /**
   * Tarjeta completa de un grupo: tipo, botones copiar/quitar, ayuda, servicios, personal y adjuntos.
   * @param {object} g
   * @param {number} i Posición del grupo (0 = Grupo 1).
   * @returns {string} HTML.
   */
  function grupoHTML(g, i) {
    const err = S.errores && (!g.tipo || (!porTrab(g) && !g.servicios.length)) ? ' has-error' : '';
    return `<section class="card bloque-card grupo" data-g="${i}">
      <header class="grupo-head"><h2>Grupo ${i + 1}</h2>
        <label class="field field--tipo${S.errores && !g.tipo ? ' has-error' : ''}"><span class="sr-only">Tipo de novedad</span><div class="sel-icono"><span data-tipo-icono>${icon(H.ICONO_TIPO[g.tipo] || 'users')}</span>
          <select data-tipo><option value="" data-ph-movil="Tipo de novedad">Selecciona el tipo de novedad</option>${tiposDisponibles().map((t) => `<option value="${t}" ${t === g.tipo ? 'selected' : ''}>${H.TIPOS[t]}</option>`).join('')}</select></div></label>
        ${S.grupos.length < 20 ? `<button type="button" class="btn btn-light btn-sm grupo-copiar" data-copiar-grupo aria-label="Copiar el grupo ${i + 1}">${icon('copy', 'btn-icon')} Copiar grupo</button>` : ''}
        ${S.grupos.length > 1 ? `<button type="button" class="btn btn-light btn-sm grupo-quitar" data-quitar-grupo aria-label="Quitar el grupo ${i + 1}">${icon('x', 'btn-icon')} Quitar grupo</button>` : ''}</header>
      <p class="form-sub">${EJEMPLOS[g.tipo]}</p>
      <div class="${err}" data-servicios-wrap>${serviciosHTML(g)}</div>
      <div class="personal" data-personal>${personalHTML(g)}</div>
      <label class="field grupo-obs"><span>Observación del grupo <small>(opcional)</small></span><textarea data-obs rows="2" maxlength="500" placeholder="Explica el motivo o cualquier detalle general de este grupo">${e(g.observacion)}</textarea></label>
      <div class="grupo-adj" data-adjuntos>${adjuntosHTML(g)}</div></section>`;
  }
  /** Elemento DOM del grupo i. */
  const elGrupo = (i) => cont.querySelector(`[data-g="${i}"]`);
  /** Repinta solo el personal del grupo i (y sus adjuntos, cuyo rótulo depende de si hay trabajadores). */
  function renderPersonal(i) {
    const g = S.grupos[i], el = elGrupo(i);
    el.querySelector('[data-personal]').innerHTML = personalHTML(g);
    if (porTrab(g)) el.querySelector('[data-servicios-wrap]').innerHTML = serviciosHTML(g); // sin trabajadores se pide el servicio del grupo
    if (g.picker) { const q = el.querySelector(`[data-pk="${g.picker}"] [data-picker-q]`); q && q.focus({ preventScroll: true }); }
    pintarAdjuntos(i); // el rótulo del adjunto cambia según haya o no trabajadores
  }
  /** Repinta solo el selector de servicios del grupo i; con `foco` devuelve el cursor al buscador. */
  function renderServicios(i, foco) {
    const g = S.grupos[i], el = elGrupo(i);
    el.querySelector('[data-servicios-wrap]').innerHTML = serviciosHTML(g);
    if (foco) el.querySelector('[data-serv-input]').focus();
  }
  /** Repinta todos los grupos. */
  function renderTodo() {
    cont.innerHTML = S.grupos.map(grupoHTML).join('');
  }
  /** Índice del grupo al que pertenece un elemento del DOM. */
  const gDe = (el) => Number(el.closest('[data-g]').dataset.g);

  /** «Agregar otro grupo» (máximo 20 en el servidor): añade un grupo y se desplaza hasta él. */
  $('f-add-grupo').addEventListener('click', () => {
    S.grupos.push(nuevoGrupo(tiposDisponibles().length === 1 ? tiposDisponibles()[0] : ''));
    renderTodo();
    const ult = elGrupo(S.grupos.length - 1); ult.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });

  /**
   * Servicios de cada grupo
   * Sugerencias del buscador de servicios del grupo i: hasta 40 por código, nombre o tarea, sin repetir los ya elegidos.
   * Se muestran agrupadas bajo el nombre de su tarea (categoría) cuando Cargoplanner la entrega.
   */
  function sugerir(i, input) {
    const g = S.grupos[i], q = input.value.trim().toLowerCase(), sug = input.closest('.serv-select').querySelector('[data-serv-sug]');
    const hallados = D.servicios.filter((s) => !g.servicios.includes(s.id) && (!q || s.id.includes(q) || s.nombre.toLowerCase().includes(q) || (s.categoria || '').toLowerCase().includes(q))).slice(0, 40);
    const orden = [...new Set(hallados.map((s) => s.categoria || ''))], todos = orden.flatMap((c) => hallados.filter((s) => (s.categoria || '') === c)); // agrupa por tarea, en el orden de la API
    // Cada tarea se puede abrir o cerrar con su botón +/−. Sin texto de búsqueda empiezan cerradas (solo se ven las tareas y cuántos servicios tienen);
    // al escribir se abren todas. Lo que la persona abre o cierra a mano se recuerda mientras no cambie el texto.
    if (sug._q !== q) { sug._q = q; sug._inv = new Set(); }
    const abierta = (c) => !c || (!!q) !== sug._inv.has(c);
    const l = todos.filter((s) => abierta(s.categoria || '')); // servicios visibles (los de tareas abiertas)
    const cuantos = (c) => todos.filter((s) => (s.categoria || '') === c).length;
    let cat = null, k = 0;
    sug.dataset.sel = l.length ? '0' : '-1';
    sug.innerHTML = todos.length ? todos.map((s) => {
      const c = s.categoria || '', nueva = c !== cat;
      cat = c;
      const cab = nueva && c ? `<li class="sug-cat" role="presentation" data-cat="${e(c)}"><span>${e(c)} <small>(${cuantos(c)})</small></span><button type="button" tabindex="-1" class="sug-mas" aria-expanded="${abierta(c)}" aria-label="${abierta(c) ? 'Ver menos' : 'Ver más'} servicios de ${e(c)}">${abierta(c) ? '−' : '+'}</button></li>` : '';
      return abierta(c) ? `${cab}<li role="option" data-id="${s.id}" aria-selected="${k++ === 0}"><span>${e(s.id)} · ${e(s.nombre)}</span></li>` : (nueva ? cab : '');
    }).join('')
      : (D.cargoplannerConectado ? '<li class="sin-res">Sin resultados</li>' : '<li class="sin-res">Aún no hay conexión con Cargoplanner: no hay servicios para mostrar.</li>');
    sug.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  /** Cierra las listas de sugerencias de servicios de los grupos. */
  const cerrarSugs = () => cont.querySelectorAll('[data-serv-sug]').forEach((s) => { s.hidden = true; });
  /** Tras cambiar los servicios del grupo: ajusta el servicio de cada fila (el único del grupo, o vacío si ya no está) y repinta. */
  function sincronizarServicios(i) {
    const g = S.grupos[i];
    todas(g).forEach((p) => { if (g.servicios.length === 1) p.servicio = g.servicios[0]; else if (!g.servicios.includes(p.servicio)) p.servicio = ''; });
    renderServicios(i, true); cerrarSugs(); renderPersonal(i);
  }
  /** Agrega un servicio al grupo i (si no estaba). */
  function agregarServ(i, id) { const g = S.grupos[i]; if (!g.servicios.includes(id)) g.servicios.push(id); sincronizarServicios(i); }

  // ── «Servicios a pagar»: buscador de servicio por código o nombre en cada trabajador ──
  // Cierra las listas del buscador de servicio por trabajador («Servicios a pagar»).
  const cerrarSvc = () => cont.querySelectorAll('[data-svc-sug]').forEach((u) => { u.hidden = true; });
  /** Grupo y fila de personal (g, p) a la que pertenece un campo de la tabla. */
  const filaDe = (el) => { const tr = el.closest('tr'), g = S.grupos[gDe(el)]; return { g, p: g[tr.dataset.k][Number(tr.dataset.i)] }; };
  /** Lista de servicios del buscador por trabajador: se posiciona con 'fixed' bajo el campo para no recortarse dentro de la tabla; muestra hasta 8 por código o nombre. */
  function sugerirSvc(input) {
    const ul = input.parentElement.querySelector('[data-svc-sug]'), q = input.dataset.q === undefined ? '' : input.dataset.q.trim().toLowerCase();
    const l = D.servicios.filter((s) => !q || s.id.toLowerCase().includes(q) || s.nombre.toLowerCase().includes(q)).slice(0, 8);
    ul.innerHTML = l.length ? l.map((s) => `<li data-svc-id="${e(s.id)}"><span>${e(s.nombre)}</span><small>${e(s.id)}</small></li>`).join('')
      : `<li class="sin-res">${D.cargoplannerConectado ? 'Sin resultados' : 'Aún no hay conexión con Cargoplanner: no hay servicios para mostrar.'}</li>`;
    const r = input.getBoundingClientRect();
    Object.assign(ul.style, { position: 'fixed', left: `${r.left}px`, top: `${r.bottom + 4}px`, width: `${Math.max(r.width, 280)}px`, right: 'auto' });
    ul.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  cont.addEventListener('focusin', (ev) => { if (ev.target.matches('[data-svc-q]')) { delete ev.target.dataset.q; ev.target.select(); sugerirSvc(ev.target); } });
  cont.addEventListener('input', (ev) => { if (ev.target.matches('[data-svc-q]')) { ev.target.dataset.q = ev.target.value; sugerirSvc(ev.target); } });
  cont.addEventListener('mousedown', (ev) => {
    const li = ev.target.closest('[data-svc-sug] li[data-svc-id]'); if (!li) return;
    ev.preventDefault();
    const input = li.closest('.svc-busca').querySelector('[data-svc-q]'), { p } = filaDe(input);
    p.servicio = li.dataset.svcId; input.value = etiquetaServ(p.servicio); input.classList.remove('err'); cerrarSvc(); input.blur();
  });
  cont.addEventListener('focusout', (ev) => {
    if (!ev.target.matches('[data-svc-q]')) return;
    const { p } = filaDe(ev.target); cerrarSvc(); ev.target.value = etiquetaServ(p.servicio); // si no eligió nada, vuelve al servicio guardado
  });
  cont.addEventListener('keydown', (ev) => {
    if (!ev.target.matches('[data-svc-q]')) return;
    if (ev.key === 'Escape') ev.target.blur();
    else if (ev.key === 'Enter') { ev.preventDefault(); const li = ev.target.parentElement.querySelector('[data-svc-sug] li[data-svc-id]'); if (li) li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }
  });
  /**
   * Al desplazar la página la lista acompaña al campo; el scroll dentro de la propia lista no la cierra.
   * Recoloca la lista fija debajo de su campo.
   */
  const ubicarSvc = (input, ul) => { const r = input.getBoundingClientRect(); Object.assign(ul.style, { left: `${r.left}px`, top: `${r.bottom + 4}px` }); };
  /** Al desplazar la página la lista acompaña al campo (el scroll dentro de la lista no la cierra); si el campo sale de pantalla, se cierra. */
  window.addEventListener('scroll', (ev) => {
    if (ev.target.nodeType === 1 && ev.target.closest && ev.target.closest('[data-svc-sug]')) return;
    cont.querySelectorAll('[data-svc-sug]:not([hidden])').forEach((ul) => {
      const input = ul.parentElement.querySelector('[data-svc-q]'), r = input.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) { input.blur(); return; } // el campo salió de la pantalla
      ubicarSvc(input, ul);
    });
  }, true);

  /** Al enfocar el buscador de servicios del grupo se muestran las sugerencias. */
  cont.addEventListener('focusin', (ev) => {
    if (ev.target.matches('[data-serv-input]')) sugerir(gDe(ev.target), ev.target);
    if (ev.target.matches('[data-picker-q]')) {
      const pk = ev.target.closest('.picker'), i = gDe(ev.target), g = S.grupos[i], ul = pk.querySelector('[data-picker-lista]');
      S.grupos.forEach((o, j) => { if (j !== i && o.picker) { o.picker = null; elGrupo(j).querySelectorAll('[data-picker-lista]').forEach((u) => { u.hidden = true; }); } });
      if (g.picker && g.picker !== pk.dataset.pk) elGrupo(i).querySelectorAll('[data-picker-lista]').forEach((u) => { u.hidden = true; });
      g.picker = pk.dataset.pk; ul.innerHTML = listaPicker(g, ev.target.value, g.picker); ul.hidden = false; ajustarAltura(ul);
    }
  });
  cont.addEventListener('keydown', (ev) => {
    const input = ev.target.closest('[data-serv-input]');
    if (!input) return;
    const i = gDe(input), g = S.grupos[i], sug = input.closest('.serv-select').querySelector('[data-serv-sug]');
    const items = [...sug.querySelectorAll('li[data-id]')];
    let sel = Number(sug.dataset.sel || 0);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (sug.hidden) return sugerir(i, input); if (!items.length) return; sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; sug.dataset.sel = String(sel); items.forEach((li, k) => li.setAttribute('aria-selected', String(k === sel))); }
    else if (ev.key === 'Enter') { ev.preventDefault(); if (items[sel]) agregarServ(i, items[sel].dataset.id); }
    else if (ev.key === 'Backspace' && !input.value && g.servicios.length) { g.servicios.pop(); sincronizarServicios(i); }
    else if (ev.key === 'Escape') cerrarSugs();
  });
  /** Elegir un servicio de la lista con el ratón. */
  /** Abrir o cerrar las tareas del buscador de servicios (botón +/− del encabezado). */
  cont.addEventListener('mousedown', (ev) => {
    const cab = ev.target.closest('[data-serv-sug] .sug-cat');
    if (!cab) return;
    ev.preventDefault();
    const sug = cab.closest('[data-serv-sug]'), c = cab.dataset.cat;
    if (sug._inv.has(c)) sug._inv.delete(c); else sug._inv.add(c);
    sugerir(gDe(cab), cab.closest('.serv-select').querySelector('[data-serv-input]'));
  });
  cont.addEventListener('mousedown', (ev) => { const li = ev.target.closest('[data-serv-sug] li[data-id]'); if (li) { ev.preventDefault(); agregarServ(gDe(li), li.dataset.id); } });

  /** Clics dentro de los grupos */
  cont.addEventListener('click', (ev) => {
    const t = ev.target;
    const sc = t.closest('.serv-caja'); if (sc && !t.closest('button')) sc.querySelector('[data-serv-input]').focus();
    const qs = t.closest('[data-quitar-serv]');
    if (qs) { const i = gDe(qs), g = S.grupos[i]; g.servicios = g.servicios.filter((s) => s !== qs.dataset.quitarServ); sincronizarServicios(i); return; }
    const cg = t.closest('[data-copiar-grupo]');
    if (cg) {
      /** Copia el grupo (tipo, servicios y trabajadores) justo debajo; no se copian los adjuntos ni los valores (unidad, cantidad, valor y comentario vuelven a lo predeterminado). */
      const i = gDe(cg), g = S.grupos[i], copia = nuevoGrupo(g.tipo);
      copia.servicios = [...g.servicios];
      copia.ligar = g.ligar; copia.varios = g.varios;
      ['ant', 'nuevo', 'pers'].forEach((k) => { copia[k] = g[k].map((p) => ({ ...p, ...(g.tipo === 'cambio' ? { comentario: '', valor: '' } : { unidad: 'Jornal', cantidad: '1', valor: '', comentario: '' }) })); });
      S.grupos.splice(i + 1, 0, copia); renderTodo();
      elGrupo(i + 1).scrollIntoView({ block: 'center', behavior: 'smooth' });
      UI.aviso(`Grupo ${i + 1} copiado como grupo ${i + 2}. Se copiaron servicios y trabajadores; los valores y adjuntos no.`, 'info', 3800);
      return;
    }
    const qg = t.closest('[data-quitar-grupo]');
    if (qg) { S.grupos.splice(gDe(qg), 1); renderTodo(); return; }
    const el = t.closest('[data-elegir]');
    if (el) {
      const i = gDe(el), g = S.grupos[i];
      const cod = el.dataset.elegir, marcados = variosServ(g) ? (g.pickerServ || []).filter((sv) => g.servicios.includes(sv) && !serviciosDe(g, cod).has(sv)) : [];
      if (marcados.length) marcados.forEach((sv) => g[g.picker].push(persona(g, cod, sv)));
      else g[g.picker].push(persona(g, cod));
      renderPersonal(i);
      if (marcados.length > 1) UI.aviso(`Trabajador agregado a ${marcados.length} servicios.`, 'ok', 2500);
      return;
    }
    const pt = t.closest('[data-pserv-todos]');
    if (pt) { const i = gDe(pt), g = S.grupos[i]; g.pickerServ = (g.pickerServ || []).length === g.servicios.length ? [] : [...g.servicios]; renderPersonal(i); return; }
    // Minimizar / expandir la barra «Asignar a varios»: solo cambia la vista, sin perder lo escrito en sus campos.
    const qt = t.closest('[data-quitar-todos]');
    if (qt) {
      const i = gDe(qt), g = S.grupos[i], k = qt.dataset.quitarTodos, n = g[k].length;
      if (n) {
        UI.confirmar({ titulo: 'Quitar trabajadores', texto: `¿Quitar ${n === 1 ? 'al trabajador' : `a los ${n} trabajadores`} de esta lista? Se pierden sus valores y comentarios.`, ok: 'Quitar todos' }).then((ok) => {
          if (ok) { g[k] = []; g.picker = null; if (k === 'ant') g.nuevo.forEach((q) => { q.vinculo = ''; q.valor = ''; }); renderPersonal(i); }
        });
      }
      return;
    }

    const pst = t.closest('[data-pserv-toggle]');
    if (pst) {
      const g = S.grupos[gDe(pst)], caja = pst.closest('.picker-serv');
      g.servMin = !(g.servMin !== false);
      caja.classList.toggle('picker-serv--min', g.servMin);
      pst.setAttribute('aria-expanded', g.servMin ? 'false' : 'true'); pst.title = g.servMin ? 'Expandir' : 'Minimizar';
      return;
    }
    const bt = t.closest('[data-bulk-toggle]');
    if (bt) {
      const g = S.grupos[gDe(bt)], caja = bt.closest('[data-bulk]');
      g.bulkMin = !g.bulkMin;
      caja.classList.toggle('bulk--min', g.bulkMin);
      bt.setAttribute('aria-expanded', g.bulkMin ? 'false' : 'true'); bt.title = g.bulkMin ? 'Expandir' : 'Minimizar';
      return;
    }
    const ba = t.closest('[data-bulk-aplicar]');
    if (ba) {
      const i = gDe(ba), g = S.grupos[i], q = (k) => ba.closest('[data-bulk]').querySelector(`[data-b="${k}"]`);
      const unidad = q('unidad').value, cantidad = q('cantidad').value.trim(), valor = q('valor').value.trim();
      if (cantidad && !(numCant(cantidad) > 0)) { UI.aviso('La cantidad debe ser un número mayor que 0, con máximo 4 decimales (ej. 1,5).', 'error', 3500); q('cantidad').focus(); return; }
      if (valor && !(num(valor) > 0)) { UI.aviso('El valor debe ser un número mayor que 0.', 'error', 3500); q('valor').focus(); return; }
      if (unidad === 'No aplica' && cantidad) { UI.aviso('Con «No aplica» no se asigna cantidad.', 'error', 3500); return; }
      if (!unidad && !cantidad && !valor) { UI.aviso('Indica al menos una unidad, cantidad o valor para aplicar.', 'info', 3500); return; }
      const soloVacios = q('vacios').checked; // solo a quienes aún no tienen valor
      const dest = soloVacios ? g.pers.filter((p) => !String(p.valor || '').trim()) : g.pers;
      dest.forEach((p) => {
        if (unidad) { p.unidad = unidad; if (unidad === 'No aplica') p.cantidad = ''; else if (!p.cantidad && !cantidad) p.cantidad = '1'; }
        if (cantidad && p.unidad !== 'No aplica') p.cantidad = cantidad;
        if (valor) p.valor = valor;
      });
      if (dest.length) g.bulkMin = true; // ya aplicada: la barra se minimiza (sigue disponible para volver a usarla)
      renderPersonal(i);
      UI.aviso(dest.length ? `Valores aplicados a ${dest.length} trabajador${dest.length === 1 ? '' : 'es'}. Puedes ajustar cada fila a mano.` : 'Ningún trabajador cumple la condición (todos ya tienen valor).', dest.length ? 'ok' : 'info', 3500);
      return;
    }
    const x = t.closest('[data-quitar-p]');
    if (x) {
      const i = gDe(x), tr = x.closest('tr'), g = S.grupos[i], [quitado] = g[tr.dataset.k].splice(Number(tr.dataset.i), 1);
      // Si se quita a quien sale, quien entra ligado a él queda sin ligar y sin valor.
      if (tr.dataset.k === 'ant' && quitado) g.nuevo.forEach((q) => { if (String(q.vinculo) === String(quitado.uid)) { q.vinculo = ''; q.valor = ''; } });
      renderPersonal(i);
    }
  });
  cont.addEventListener('input', (ev) => {
    const t = ev.target;
    // Cantidad y valor (en las filas y en la barra «Asignar a varios») solo aceptan dígitos, punto y coma.
    if (t.matches('[data-f="cantidad"], [data-b="cantidad"]')) { const l = t.value.replace(/[^\d.,]/g, '').slice(0, 14); if (l !== t.value) t.value = l; }
    // Valor en pesos: se formatea con puntos de miles mientras se escribe y el cursor se queda donde estaba.
    if (t.matches('[data-f="valor"], [data-b="valor"]')) {
      let crudo = t.value, pos = t.selectionStart, pegado = false;
      if (ev.inputType === 'insertFromPaste' || ev.inputType === 'insertFromDrop') {
        const n = num(crudo.replace(/[^\d.,]/g, '')); pegado = true;
        if (Number.isFinite(n)) crudo = String(n).replace('.', ',');
      } else if (ev.data === '.') { // un punto tecleado se toma como coma decimal (los miles los pone el campo)
        const antes = crudo.slice(0, pos - 1), despues = crudo.slice(pos);
        crudo = antes + (antes.includes(',') || despues.includes(',') ? '' : ',') + despues;
        if (crudo.length < pos) pos--;
      }
      const cuenta = pegado ? Infinity : crudo.slice(0, pos).replace(/[^\d,]/g, '').length, salida = formatoValor(crudo);
      if (salida !== t.value) {
        t.value = salida;
        let n = 0, np = salida.length;
        if (cuenta !== Infinity) { np = 0; while (np < salida.length && n < cuenta) { if (/[\d,]/.test(salida[np])) n++; np++; } }
        t.setSelectionRange(np, np);
      }
    }
    if (t.matches('[data-serv-input]')) { sugerir(gDe(t), t); return; }
    const i = t.closest('[data-g]') && gDe(t);
    if (t.matches('[data-picker-q]')) { const pk = t.closest('.picker'), ul = pk.querySelector('[data-picker-lista]'); S.grupos[i].picker = pk.dataset.pk; ul.innerHTML = listaPicker(S.grupos[i], t.value, pk.dataset.pk); ajustarAltura(ul); ul.hidden = false; return; }
    const c = t.closest('[data-f]'); if (!c) return;
    const tr = c.closest('tr'), g = S.grupos[i];
    if (c.dataset.f === 'valor' && g.tipo === 'cambio' && g.ligar && g.varios && tr.dataset.k === 'nuevo') { // tope: a cada «entra» solo se le puede asignar lo que aún resta por repartir del total de quien sale
      const fila = g.nuevo[Number(tr.dataset.i)], sale = g.ant.find((x) => fila.vinculo && String(x.uid) === String(fila.vinculo));
      if (sale) {
        const total = num(sale.valor) || 0, otros = g.nuevo.filter((q) => q !== fila && String(q.vinculo) === String(sale.uid)).reduce((t, q) => t + Math.round((num(q.valor) || 0) * 100), 0);
        const max = Math.max(0, Math.round(total * 100) - otros) / 100;
        if (num(c.value) > max) {
          c.value = max > 0 ? formatoValor(String(max).replace('.', ',')) : '';
          UI.aviso(total > 0 ? (max > 0 ? `Solo quedan ${H.fmtCOP(max)} por asignar de ${H.fmtCOP(total)}.` : `Ya se asignó todo el valor (${H.fmtCOP(total)}).`) : 'Primero escribe el valor total de quien sale.', 'info', 3000);
        }
      }
    }
    g[tr.dataset.k][Number(tr.dataset.i)][c.dataset.f] = c.value; c.classList.remove('err');
    if (c.dataset.f === 'valor' && g.tipo === 'cambio' && g.ligar && g.varios) { // refleja en vivo cuánto se ha repartido del total de quien sale
      const fila = g[tr.dataset.k][Number(tr.dataset.i)], sale = tr.dataset.k === 'ant' ? fila : g.ant.find((x) => fila.vinculo && String(x.uid) === String(fila.vinculo));
      const cel = sale && elGrupo(i).querySelector(`[data-resto="${sale.uid}"]`); if (cel) cel.textContent = reparto(g, sale).texto;
    }
    if (c.dataset.f === 'valor' && g.tipo === 'cambio' && g.ligar && !g.varios && tr.dataset.k === 'nuevo') { // refleja en vivo el valor (negativo) en la fila de quien sale
      const v = num(g.nuevo[Number(tr.dataset.i)].valor), cel = elGrupo(i).querySelector(`[data-valvinculo="${g.nuevo[Number(tr.dataset.i)].vinculo}"]`);
      if (cel) cel.textContent = v > 0 ? `−${H.fmtCOP(v)}` : '—';
    }
    if (c.dataset.f === 'valor' && g.tipo !== 'cambio') { const total = g.pers.reduce((s, p) => s + (num(p.valor) || 0), 0), tl = elGrupo(i).querySelector('.total-linea strong'); if (tl) tl.textContent = `Total ${H.fmtCOP(total)}`; }
  });
  cont.addEventListener('change', (ev) => {
    const t = ev.target, i = t.closest('[data-g]') && gDe(t);
    if (t.matches('[data-tipo]')) {
      const g = S.grupos[i];
      if (t.value === g.tipo) return;
      /**
       * El personal solo se pierde al pasar de/hacia «Cambio de personal» (sale/entra no equivale a unidad y valor).
       * Entre los demás tipos se conserva todo (servicios, trabajadores, unidad, cantidad, valor y comentario).
       */
      const antes = g.tipo, cruza = (antes === 'cambio') !== (t.value === 'cambio') && antes !== '';
      /** Aplica el cambio de tipo: vacía el personal si cruza «Cambio de personal», conserva el resto y repinta. */
      const aplicarTipo = () => {
        if (cruza || antes === '') { g.ant = []; g.nuevo = []; g.pers = []; }
        if (antes === 'servicios_pagar' && t.value !== 'servicios_pagar') g.servicios = [...new Set([...g.pers.map((p) => p.servicio).filter(Boolean), ...g.servicios])];
        if (t.value === 'servicios_pagar' && g.servicios.length === 1) g.pers.forEach((p) => { if (!p.servicio) p.servicio = g.servicios[0]; });
        g.tipo = t.value; g.picker = null;
        const el = elGrupo(i); el.querySelector('[data-tipo-icono]').innerHTML = icon(H.ICONO_TIPO[g.tipo] || 'users'); el.querySelector('.form-sub').textContent = EJEMPLOS[g.tipo];
        t.closest('.field--tipo').classList.remove('has-error');
        el.querySelector('[data-servicios-wrap]').innerHTML = serviciosHTML(g);
        renderPersonal(i);
      };
      if (cruza && todas(g).length) {
        UI.confirmar({ titulo: 'Cambiar el tipo de novedad', texto: 'Al cambiar entre «Cambio de personal» y los demás tipos se borra el personal ya agregado en este grupo. ¿Continuar?', ok: 'Cambiar tipo' }).then((ok) => { if (ok) aplicarTipo(); else t.value = g.tipo; });
        return;
      }
      aplicarTipo(); return;
    }
    if (t.matches('[data-varios]')) { // «Un trabajador que sale cubre a varios»: al cambiar de modo se deshacen las ligaduras (los valores se piden de otra forma)
      const g = S.grupos[i], activar = t.checked, hayLigas = g.nuevo.some((q) => q.vinculo);
      const aplicar = () => { g.varios = activar; [...g.ant, ...g.nuevo].forEach((p) => { p.vinculo = ''; p.valor = ''; }); renderPersonal(i); };
      if (hayLigas) UI.confirmar({ titulo: 'Cambiar el modo de valores', texto: 'Al cambiar este modo se quitan las ligaduras y los valores de este grupo. ¿Continuar?', ok: 'Continuar' }).then((ok) => { if (ok) aplicar(); else t.checked = !activar; });
      else aplicar();
      return;
    }
    if (t.matches('[data-retirados]')) {
      const g = S.grupos[i], pk = t.closest('header').querySelector('.picker'), ul = pk.querySelector('[data-picker-lista]'), q = pk.querySelector('[data-picker-q]');
      g.retirados = t.checked;
      elGrupo(i).querySelectorAll('[data-retirados]').forEach((c) => { c.checked = t.checked; }); // «sale» y «entra» comparten la opción
      q.focus(); // abre esta lista y cierra las demás
      ul.innerHTML = listaPicker(g, q.value, pk.dataset.pk); ul.hidden = false; ajustarAltura(ul);
      return;
    }
    if (t.matches('[data-pserv]')) { const g = S.grupos[i]; g.pickerServ = [...t.closest('.picker-serv').querySelectorAll('[data-pserv]:checked')].map((x) => x.value); renderPersonal(i); return; }
    if (t.matches('[data-b="unidad"]')) {
      // «No aplica» no lleva cantidad: se vacía y se bloquea el campo de la barra.
      const cant = t.closest('[data-bulk]').querySelector('[data-b="cantidad"]'), na = t.value === 'No aplica';
      cant.disabled = na; cant.placeholder = na ? '—' : 'Ej. 1,5'; if (na) cant.value = '';
      return;
    }
    if (t.matches('[data-obs]')) { S.grupos[i].observacion = t.value; return; }
    const c = t.closest('[data-f]'); if (!c) return;
    const tr = c.closest('tr'), g = S.grupos[i], p = g[tr.dataset.k][Number(tr.dataset.i)];
    p[c.dataset.f] = c.value;
    if (c.dataset.f === 'unidad') { p.cantidad = c.value === 'No aplica' ? '' : (p.cantidad || '1'); renderPersonal(i); }
    else if (c.dataset.f === 'vinculo') { if (!p.vinculo) p.valor = ''; renderPersonal(i); } // ligar o desligar: repinta las dos listas
    else if (c.dataset.f === 'servicio' && S.errores) renderPersonal(i); // al corregir el servicio se actualiza la marca de repetidos
    else c.classList.remove('err');
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.serv-select')) cerrarSugs();
    if (!ev.target.closest('.picker, .picker-serv')) S.grupos.forEach((g, i) => { if (g.picker) { g.picker = null; if (elGrupo(i)) renderPersonal(i); } });
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') S.grupos.forEach((g, i) => { if (g.picker) { g.picker = null; renderPersonal(i); } }); });

  // ── Adjuntos (opcionales, uno o varios por grupo) ──
  // Bytes -> '1,2 MB' o '35 KB'.
  const tam = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  /** Etiqueta y clase del icono de archivo según la extensión (PDF o XLS). */
  const extIcon = (n) => { const x = n.split('.').pop().toLowerCase(); return x === 'pdf' ? ['PDF', 'pdf'] : ['XLS', 'xls']; };
  /**
   * Zona de adjuntos de un grupo: rótulo (obligatorio si el grupo no tiene trabajadores), área para soltar archivos y lista
   * de los existentes y los nuevos con botón de quitar.
   * @param {object} g
   * @returns {string} HTML.
   */
  function adjuntosHTML(g) {
    const fila = (nombre, tamano, atr) => { const [t, c] = extIcon(nombre); return `<li><span class="ext ext--${c}">${t}</span><div><strong>${e(nombre)}</strong><small>${tam(tamano)}</small></div><button type="button" class="x-btn" ${atr} aria-label="Quitar ${e(nombre)}">${icon('x')}</button></li>`; };
    const lista = g.existentes.map((a) => fila(a.nombre, a.tamano, `data-quitar-exist="${a.id}"`)).join('') + g.archivos.map((a, i) => fila(a.name, a.size, `data-quitar-arch="${i}"`)).join('');
    return `<div class="adj-grupo"><div class="adj-titulo">${icon('paperclip')}<span>Adjuntos del grupo <small>(${g.tipo && g.tipo !== 'cambio' && !g.pers.length ? 'obligatorio sin trabajadores' : 'opcional'})</small></span></div>
      <label class="dropzone dropzone--fila" data-drop><input type="file" data-arch-input multiple accept=".pdf,.xlsx">${icon('upload', 'dropzone-icono')}<span><strong>Arrastra un archivo o selecciona</strong><small>PDF o Excel (.xlsx), máx. 1 MB cada uno · hasta ${MAX_ARCH} por grupo</small></span></label></div>
      ${lista ? `<ul class="archivos archivos--fila">${lista}</ul>` : ''}`;
  }
  /** Repinta la zona de adjuntos del grupo i. */
  const pintarAdjuntos = (i) => { elGrupo(i).querySelector('[data-adjuntos]').innerHTML = adjuntosHTML(S.grupos[i]); };
  /**
   * Agrega archivos al grupo i validando: solo .pdf/.xlsx, máximo 1 MB cada uno y máximo 5 por grupo. Avisa de cada rechazado.
   * @param {number} i Grupo.
   * @param {File[]} files
   */
  function sumar(i, files) {
    const g = S.grupos[i];
    files.forEach((f) => {
      if (!/\.(pdf|xlsx)$/i.test(f.name)) return UI.aviso(`"${f.name}": solo se permiten archivos PDF o Excel (.xlsx).`, 'error');
      if (f.size > MB1) return UI.aviso(`"${f.name}" supera 1 MB.`, 'error');
      if (g.existentes.length + g.archivos.length >= MAX_ARCH) return UI.aviso(`Cada grupo admite máximo ${MAX_ARCH} archivos.`, 'error');
      g.archivos.push(f);
    });
    renderPersonal(i); // también repinta los adjuntos y el contador
  }
  cont.addEventListener('change', (ev) => {
    const inp = ev.target.closest('[data-arch-input]'); if (!inp) return;
    sumar(gDe(inp), [...inp.files]); inp.value = '';
  });
  /** Arrastrar y soltar archivos sobre la zona de adjuntos. */
  ['dragenter', 'dragover'].forEach((t) => cont.addEventListener(t, (ev) => { const d = ev.target.closest('[data-drop]'); if (d) { ev.preventDefault(); d.classList.add('arrastrando'); } }));
  ['dragleave', 'drop'].forEach((t) => cont.addEventListener(t, (ev) => {
    const d = ev.target.closest('[data-drop]'); if (!d) return;
    ev.preventDefault(); d.classList.remove('arrastrando');
    if (t === 'drop') sumar(gDe(d), [...ev.dataTransfer.files]);
  }));
  cont.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-quitar-arch]'), x = ev.target.closest('[data-quitar-exist]');
    if (!b && !x) return;
    const i = gDe(b || x), g = S.grupos[i];
    if (b) g.archivos.splice(Number(b.dataset.quitarArch), 1);
    else g.existentes = g.existentes.filter((a) => a.id !== Number(x.dataset.quitarExist));
    renderPersonal(i);
  });

  // ── Validar y guardar ──
  /**
   * Valida el formulario antes de enviarlo y marca los campos con error. Revisa fecha, zona específica y coordinador, y por grupo:
   * tipo, servicio, que haya trabajadores o adjunto y los campos de cada fila (servicio, cantidad, valor).
   * @returns {{ok:boolean, msg:string}} msg = primer problema y cuántos más hay (vacío si todo está bien).
   */
  function validar() {
    S.errores = true;
    const faltas = []; // cada problema con su explicación, para decirle a la persona qué corregir
    const marca = (n, malo, texto) => { if (malo) { form.querySelector(`[data-campo="${n}"]`).classList.add('has-error'); faltas.push(texto); } };
    marca('fecha', !form.fecha.value, 'la fecha'); marca('subzona', !form.subzona.value, 'la zona específica'); marca('coordinador', !form.coordinador.value, 'el coordinador');
    S.grupos.forEach((g, i) => {
      const gr = `Grupo ${i + 1}`;
      if (!g.tipo) { faltas.push(`${gr}: elige el tipo de novedad`); return; }
      if ((!porTrab(g) || !g.pers.length) && !g.servicios.length) faltas.push(`${gr}: agrega al menos un servicio`);
      if (g.tipo === 'cambio') { if (!g.ant.length && !g.nuevo.length) faltas.push(`${gr}: agrega al menos un trabajador que sale o que entra`); }
      else if (!g.pers.length && !hayAdj(g)) faltas.push(`${gr}: agrega trabajadores o sube un adjunto`);
      if (duplicadas(g).size) faltas.push(`${gr}: hay trabajadores repetidos con el mismo servicio`);
      if (g.tipo === 'cambio' && g.ligar && g.varios) g.ant.forEach((sv) => { const r = reparto(g, sv); if (r.lig.length && r.total > 0 && r.falta !== 0) faltas.push(`${gr}: lo que entra a cargo de ${sv.nombre} debe sumar ${H.fmtCOP(r.total)} (${r.falta > 0 ? `faltan ${H.fmtCOP(r.falta)}` : `se pasa por ${H.fmtCOP(-r.falta)}`})`); });
      const campos = new Set();
      [['ant', g.ant], ['nuevo', g.nuevo], ['pers', g.pers]].forEach(([k, l]) => l.forEach((p) => { Object.keys(errFila(g, p, k)).forEach((c) => campos.add(c)); }));
      if (campos.size) faltas.push(`${gr}: revisa ${[...campos].map((c) => ({ servicio: 'el servicio', cantidad: 'la cantidad', valor: 'el valor', unidad: 'la unidad de pago (sin valor no puede ser «No aplica»)' }[c] || c)).join(', ')} de los trabajadores`);
    });
    renderTodo();
    const msg = faltas.length ? `Falta corregir: ${faltas[0]}${faltas.length > 1 ? ` (y ${faltas.length - 1} más)` : ''}.` : '';
    return { ok: !faltas.length, msg };
  }
  // Guardar: valida, arma el JSON (datos generales + grupos con detalles) y los archivos nuevos por grupo, y crea o edita en el servidor.
    /** Si sale bien deja el aviso en sessionStorage y vuelve a /novedades. */
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (S.enviando) return;
    const v = validar();
    if (!v.ok) {
      UI.aviso(v.msg, 'error');
      const primero = form.querySelector('.has-error, .err, .nota-aviso--err'); primero && primero.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const sub = form.subzona.value;
    const grupos = S.grupos.map((g) => ({
      tipo: g.tipo, observacion: g.observacion.trim(), servicios: porTrab(g) && g.pers.length ? [...new Set(g.pers.map((p) => p.servicio).filter(Boolean))] : [...g.servicios], adjuntos: g.existentes.map((a) => a.id),
      detalles: g.tipo === 'cambio'
        ? (() => {
          // Valores ligados: cada «entra» ligado numera su pareja (1, 2, ...) y comparte vinculo y valor con el «sale» al que apunta; el resto va sin vinculo ni valor.
          const ligados = g.ligar ? g.nuevo.filter((p) => p.vinculo && g.ant.some((s) => String(s.uid) === String(p.vinculo))) : [];
          // Modo «varios»: una pareja por cada «sale» con entrantes; quien sale lleva el total y cada «entra» el valor que se le asignó.
          const conEntra = g.ligar && g.varios ? g.ant.filter((s) => ligados.some((q) => String(q.vinculo) === String(s.uid))) : [];
          const ligaduraVarios = (p, sale) => {
            if (sale) { const n = conEntra.indexOf(p); return n < 0 ? {} : { vinculo: n + 1, valor: num(p.valor) }; }
            const s = conEntra.find((x) => String(x.uid) === String(p.vinculo));
            return s ? { vinculo: conEntra.indexOf(s) + 1, valor: num(p.valor) } : {};
          };
          const ligadura = (p, sale) => {
            if (g.varios) return ligaduraVarios(p, sale); const n = ligados.findIndex((q) => (sale ? String(q.vinculo) === String(p.uid) : q === p)); return n < 0 ? {} : { vinculo: n + 1, valor: num(ligados[n].valor) }; };
          return [...g.ant.map((p) => ({ sentido: 'sale', servicio: p.servicio || g.servicios[0], codigo: p.cod, comentario: p.comentario.trim(), ...ligadura(p, true) })), ...g.nuevo.map((p) => ({ sentido: 'entra', servicio: p.servicio || g.servicios[0], codigo: p.cod, comentario: p.comentario.trim(), ...ligadura(p, false) }))];
        })()
        : g.pers.map((p) => ({ servicio: p.servicio || g.servicios[0], codigo: p.cod, unidad: p.unidad, cantidad: p.unidad === 'No aplica' ? null : numCant(p.cantidad), valor: g.tipo === 'cambio_valor' && !String(p.valor).trim() ? null : num(p.valor), comentario: p.comentario.trim() })),
    }));
    const datos = {
      fecha: form.fecha.value, zona: H.zonaDe(sub), subzona: sub, coordinadorId: Number(form.coordinador.value), grupos,
    };
    const boton = $('f-guardar');
    S.enviando = true; boton.disabled = true;
    try {
      const n = await H.guardar(modo === 'editar' ? base.id : null, datos, S.grupos.map((g) => g.archivos));
      try { sessionStorage.setItem('nomina_aviso', modo === 'editar' ? `Novedad #${n.id} actualizada.` : `Novedad #${n.id} registrada.`); sessionStorage.setItem('nomina_nueva', String(n.id)); } catch (_) { /* ignorado */ }
      location.href = RUTA('/novedades');
    } catch (err) {
      S.enviando = false; boton.disabled = false;
      UI.aviso(err.message, 'error', 5000);
    }
  });

  // ── Arranque ──
  // ── Arranque: fecha de hoy y zona por defecto; al editar se carga la novedad existente (si no puede editarla, vuelve al listado) ──
  form.fecha.value = D.hoy; opcionesSemana();
  if (esCoord) { const z = D.zonas[D.usuario.zona]; form.subzona.value = z.length === 1 ? z[0] : ''; }
  if (modo === 'crear') {
    S.grupos = [nuevoGrupo(tiposDisponibles().length === 1 ? tiposDisponibles()[0] : '')];
  } else {
    const permitido = base && H.puede(base, 'editar');
    if (!permitido) { try { sessionStorage.setItem('nomina_aviso', 'No tienes permiso para esa acción o la novedad no existe.'); } catch (_) { /* ignorado */ } location.href = RUTA('/novedades'); return; }
    form.fecha.value = base.fechaNovedad; $('f-guardar-txt').textContent = 'Guardar cambios';
    opcionesSemana();
    form.subzona.value = base.subzona; opcionesCoordinador(); form.coordinador.value = String(base.coordinadorId);
    S.grupos = base.grupos.map((bg) => {
      const g = nuevoGrupo(bg.tipo); g.servicios = [...bg.servicios]; g.observacion = bg.observacion || '';
      if (modo === 'editar') g.existentes = (bg.archivos || []).map((a) => ({ ...a }));
      const pers = (nombre, cod, d) => ({ nombre, cod, servicio: d.servicio, cantidad: '1', unidad: 'Jornal', valor: '', comentario: d.comentario || '', uid: ++uidN, vinculo: '' });
      if (bg.tipo === 'cambio') {
        const sale = bg.detalles.filter((d) => d.sentido === 'sale'), entra = bg.detalles.filter((d) => d.sentido === 'entra');
        g.ant = sale.map((d) => pers(d.trabajador, d.cod, d));
        g.nuevo = entra.map((d) => pers(d.trabajador, d.cod, d));
        // Valores ligados guardados: cada «entra» vuelve a apuntar al «sale» de su misma pareja.
        entra.forEach((d, j) => {
          const s = d.vinculo === undefined ? -1 : sale.findIndex((x) => x.vinculo === d.vinculo);
          if (s >= 0) { g.nuevo[j].vinculo = g.ant[s].uid; g.nuevo[j].valor = textoNum(d.valor); }
        });
        // Si algún par tiene más de un «entra», se carga en modo «varios»: el valor total vive en quien sale.
        if (entra.some((d) => d.vinculo !== undefined && entra.filter((x) => x.vinculo === d.vinculo).length > 1)) {
          g.varios = true;
          sale.forEach((d, s) => { if (d.vinculo !== undefined) g.ant[s].valor = textoNum(d.valor); });
        }
      }
      else g.pers = bg.detalles.map((d) => ({ ...pers(d.trabajador, d.cod, d), cantidad: textoNum(d.cantidad), unidad: d.unidad, valor: textoNum(d.valor), comentario: d.comentario || '' }));
      return g;
    });
  }
  renderTodo();
})();
