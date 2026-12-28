// Cupos por turno del restaurante (tabla cupos de Airtable): horario del turno y cuántos adultos entran.
// cons_disp y reservar solo aceptan los horarios de esta tabla y frenan al llegar al cupo (los niños no cuentan).
const ViewConfigCuposResto = (() => {
  const elEstado = () => document.getElementById("cupos-resto-estado");
  const elContent = () => document.getElementById("cupos-resto-content");

  let listenersAttached = false;
  let items = [];
  let editId = null;

  const esc = v => Utils.escapeHtml(v === undefined || v === null ? "" : String(v));

  function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    elContent().addEventListener("submit", async (ev) => {
      const form = ev.target.closest(".config-form");
      if (!form) return;
      ev.preventDefault();
      await handleSubmit(form);
    });

    elContent().addEventListener("click", async (ev) => {
      const btnEditar = ev.target.closest(".config-btn-editar");
      if (btnEditar) {
        editId = btnEditar.dataset.id;
        renderTodo();
        const form = elContent().querySelector(".config-form");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (ev.target.closest(".config-btn-cancelar")) {
        editId = null;
        renderTodo();
        return;
      }
      const btnBorrar = ev.target.closest(".config-btn-borrar");
      if (btnBorrar) await handleBorrar(btnBorrar.dataset.id);
    });
  }

  // Mediodía hasta las 17:00, el resto es noche (solo para agrupar la lista)
  const esMediodia = h => (h || "") < "17:00";

  function tarjetaHtml(t) {
    const cupo = t.cupo === 0 ? "cerrado (cupo 0)" : `${t.cupo === null ? "—" : t.cupo} adultos`;
    return `
      <div class="card">
        <div class="card-row">
          <div class="card-main">
            <div class="card-title">${esc(t.horario || "(sin horario)")}</div>
            <div class="card-sub">${esc(cupo)}</div>
          </div>
        </div>
        <div class="card-asignar">
          <button type="button" class="btn-secundario config-btn-editar" data-id="${esc(t.id)}">Editar</button>
          <button type="button" class="btn-peligro config-btn-borrar" data-id="${esc(t.id)}">Borrar</button>
        </div>
      </div>`;
  }

  function campo(id, label, inputHtml) {
    return `
      <div class="form-field">
        <label for="${id}">${label}</label>
        ${inputHtml}
      </div>`;
  }

  function formHtml(t) {
    const editando = !!t;
    return `
      <form class="reserva-form config-form">
        <div class="form-row">
          ${campo("cupos-resto-horario", "Horario del turno *", `<input type="time" id="cupos-resto-horario" name="horario" required step="300" value="${esc(t && t.horario)}">`)}
          ${campo("cupos-resto-cupo", "Cupo (adultos) *", `<input type="number" id="cupos-resto-cupo" name="cupo" required min="0" max="500" step="1" value="${esc(t ? t.cupo : "")}">`)}
        </div>
        <div class="reserva-buscar-fila">
          <button type="submit" class="btn-crear-reserva">${editando ? "Guardar cambios" : "Agregar turno"}</button>
          ${editando ? `<button type="button" class="btn-secundario config-btn-cancelar">Cancelar edición</button>` : ""}
        </div>
      </form>`;
  }

  function listaHtml(lista, vacio) {
    return lista.length ? lista.map(tarjetaHtml).join("") : `<div class="empty-msg">${vacio}</div>`;
  }

  function renderTodo() {
    const editando = editId ? items.find(i => i.id === editId) : null;
    if (!editando) editId = null;
    const mediodia = items.filter(i => esMediodia(i.horario));
    const noche = items.filter(i => !esMediodia(i.horario));
    elContent().innerHTML = `
      <div class="config-section">
        <div class="section-title">${editando ? "Editar turno" : "Agregar turno"}</div>
        <p class="reserva-buscar-msg">Cuántos adultos se pueden reservar en cada horario de turno (los niños no cuentan). El agente y las reservas del panel solo toman horarios de esta lista y frenan al llegar al cupo; cupo 0 cierra el turno. Agregar un horario no abre días nuevos: el turno vale solo dentro del horario de atención de cada día.</p>
        ${formHtml(editando)}
      </div>
      <div class="config-section">
        <div class="section-title">Mediodía</div>
        <div class="config-lista">${listaHtml(mediodia, "Sin turnos de mediodía.")}</div>
      </div>
      <div class="config-section">
        <div class="section-title">Noche</div>
        <div class="config-lista">${listaHtml(noche, "Sin turnos de noche.")}</div>
      </div>`;
  }

  async function handleSubmit(form) {
    const horario = form.querySelector('[name="horario"]').value.slice(0, 5);
    const cupo = form.querySelector('[name="cupo"]').value.trim();
    const repetido = items.find(i => i.horario === horario && i.id !== editId);
    if (repetido) {
      alert(`Ya hay un turno a las ${horario}. Editá ese.`);
      return;
    }
    const btn = form.querySelector(".btn-crear-reserva");
    const textoOriginal = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      const res = editId
        ? await Api.configEditar("cupos-resto", { id: editId, horario, cupo: Number(cupo) })
        : await Api.configCrear("cupos-resto", { horario, cupo: Number(cupo) });
      if (!res.ok) throw new Error(res.error || "No se pudo guardar el turno.");
      editId = null;
      await cargar();
      renderTodo();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  }

  async function handleBorrar(id) {
    const t = items.find(i => i.id === id);
    const nombre = t ? `el turno de las ${t.horario}` : "este turno";
    if (!confirm(`¿Confirmás borrar ${nombre}? Ese horario deja de aceptar reservas (las ya hechas no se tocan).`)) return;
    try {
      const res = await Api.configBorrar("cupos-resto", id);
      if (!res.ok) throw new Error(res.error || "No se pudo borrar el turno.");
      if (editId === id) editId = null;
      await cargar();
      renderTodo();
    } catch (err) {
      alert(err.message);
    }
  }

  async function cargar() {
    const res = await Api.configListar("cupos-resto");
    if (!res.ok) throw new Error(res.error || "No se pudieron cargar los cupos.");
    items = res.items || [];
  }

  async function render() {
    attachListeners();
    elEstado().textContent = "Cargando…";
    elEstado().classList.remove("error");
    editId = null;
    try {
      await cargar();
      elEstado().textContent = "";
      renderTodo();
    } catch (err) {
      elEstado().textContent = err.message;
      elEstado().classList.add("error");
    }
  }

  return { render };
})();
