import { labelFor, contactFamily } from "./capture-utils.mjs?v=20261224-v72";

export function createManualRedaction(canvas, onChange) {

    const ctx = canvas.getContext("2d");
    const toggle = document.getElementById("manualToggle");
    const undo = document.getElementById("manualUndo");
    const count = document.getElementById("manualCount");

    let baseline = null;
    let automatic = [];
    let masks = [];
    let history = [];
    let future = [];
    let selected = null;
    let enabled = false;
    let strict = true;
    let start = null;
    let pointerId = null;
    let nextId = 1;
    const detectedValues = new Map();
    let showValues = true;

    function el(tag, text, parent) {

        const node = document.createElement(tag);

        if (text) node.textContent = text;

        parent.appendChild(node);

        return node;
    }

    function button(text, parent, handler) {

        const b = el("button", text, parent);
        b.type = "button";
        b.addEventListener("click", handler);

        return b;
    }

    const panel = el(
        "section", "", toggle.parentElement
    );

    panel.className = "mask-manager";

    el("h3", "Gestion individuelle des masques", panel);

    const modeLabel = el("label", "Mode de protection : ", panel);
    const mode = el("select", "", modeLabel);

    for (const [value, label] of [
        ["strict", "Strict"],
        ["flexible", "Flexible"]
    ]) {

        const option = el("option", label, mode);
        option.value = value;
    }

    const toolbar = el("div", "", panel);

    const redo = button(
        "Retablir", toolbar, redoAction
    );

    const restore = button(
        "Restaurer toutes les protections",
        toolbar,
        restoreAll
    );

    const valueButton = button("Afficher les valeurs originales", panel, () => {
        showValues = !showValues;
        controls();
    });
    const list = el("div", "", panel);
    list.className = "mask-list";

    const editor = el("div", "", panel);
    editor.className = "mask-editor";

    const info = el("p", "", panel);
    info.className = "mask-info";

    function clone(value) {
        return structuredClone(value);
    }

    function checkpoint() {

        history.push(clone(masks));

        if (history.length > 50) history.shift();

        future = [];
    }

    function cancelDrag() {

        const id = pointerId;

        start = null;
        pointerId = null;

        if (id !== null &&
            canvas.hasPointerCapture(id)) {

            canvas.releasePointerCapture(id);
        }
    }

    function paint(b) {

        ctx.fillStyle = "#000000";

        ctx.fillRect(
            b.x0, b.y0,
            b.x1 - b.x0,
            b.y1 - b.y0
        );
    }

    function render(preview = null) {

        if (!baseline) return;

        ctx.putImageData(baseline, 0, 0);

        for (const mask of masks) {

            if (mask.active) paint(mask.bbox);
        }

        if (preview) paint(preview);
    }

    function notify() {

        const manualCount = masks.filter(
            m => m.source === "manual" && m.active
        ).length;

        const activeCount = masks.filter(
            m => m.active
        ).length;

        const revealedCount = masks.filter(
            m => m.source === "automatic" && !m.active
        ).length;

        count.textContent = String(manualCount);

        document.getElementById("regions").textContent =
            String(activeCount);

        info.textContent =
            activeCount + " protection(s) active(s) - " +
            revealedCount + " masque(s) automatique(s) retire(s).";

        onChange(manualCount);
    }

    function refresh() {

        render();
        controls();
        notify();
    }

    function canEdit(mask) {

        return mask.source === "manual" || !strict;
    }

    function confirmChange(mask) {

        if (mask.source !== "automatic") return true;

        return window.confirm(
            "Cette modification peut reveler une " +
            "information confidentielle (" +
            mask.type + "). Continuer ?"
        );
    }

    function setActive(id, active) {

        const mask = masks.find(m => m.id === id);

        if (!mask || mask.active === active) return;

        if (!active && !canEdit(mask)) return;

        if (!active && mask.source === "automatic" && contactFamily(mask) && !strict) {
            if (!window.confirm("Autoriser cette information (" + displayType(mask.type) + ") à rester visible dans le PNG exporté ? Elle sera indiquée comme exception volontaire. Les autres données restent contrôlées.")) return;
        } else if (!active && !confirmChange(mask)) return;

        checkpoint();

        mask.active = active;
        mask.exportAllowed = !active && !strict && mask.source === "automatic" && !!contactFamily(mask);

        refresh();
    }

    function undoAction() {

        if (!history.length) return;

        cancelDrag();

        future.push(clone(masks));
        masks = history.pop();

        selected = null;

        refresh();
    }

    function redoAction() {

        if (!future.length) return;

        cancelDrag();

        history.push(clone(masks));
        masks = future.pop();

        selected = null;

        refresh();
    }

    function restoreAll() {

        if (!baseline) return;

        cancelDrag();
        checkpoint();

        const manualMasks = masks.filter(
            m => m.source === "manual"
        );

        masks = [
            ...clone(automatic),
            ...manualMasks
        ];

        selected = null;

        refresh();
    }

    // Repère visuel indépendant des pixels du canvas et de l'export.
    function showSelection(mask) {
        for (const id of ["originalSelection", "protectedSelection"]) {
            const outline = document.getElementById(id);
            if (!outline) continue;
            outline.hidden = !mask || !baseline || !canvas.width || !canvas.height;
            if (outline.hidden) continue;
            const b = mask.bbox;
            outline.style.left = 100 * b.x0 / canvas.width + "%";
            outline.style.top = 100 * b.y0 / canvas.height + "%";
            outline.style.width = 100 * (b.x1 - b.x0) / canvas.width + "%";
            outline.style.height = 100 * (b.y1 - b.y0) / canvas.height + "%";
        }
    }

    function displayType(type) {
        const labels = {
            NER_GIVENNAME: "Prénom", NER_SURNAME: "Nom", NER_NAME_CANDIDATE: "Nom détecté à vérifier",
            NER_LASTNAME: "Nom", NER_FIRSTNAME: "Prénom",
            NER_EMAIL: "Adresse e-mail", EMAIL: "Adresse e-mail",
            NER_USERNAME: "Identifiant", USERNAME: "Identifiant",
            PASSWORD: "Mot de passe", NER_PASSWORD: "Mot de passe",
            MFA: "Code MFA", MFA_CODE: "Code MFA",
            IP: "Adresse IP", IP_ADDRESS: "Adresse IP", IPADDRESS: "Adresse IP",
            FACE: "Visage", MANUEL: "Masque manuel",
            PHONE: "Téléphone", PHONE_NUMBER: "Téléphone"
        };
        return labels[String(type).toUpperCase()] || labelFor(type);
    }

    function selectMask(id) {

        selected = id;
        enabled = false;

        controls();
        const row = list.querySelector(".mask-selected");
        if (row) {
            const bounds = list.getBoundingClientRect();
            const r = row.getBoundingClientRect();
            if (r.top < bounds.top) list.scrollTop -= bounds.top - r.top;
            else if (r.bottom > bounds.bottom) list.scrollTop += r.bottom - bounds.bottom;
        }
    }

    function controls() {

        toggle.disabled = !baseline;
        valueButton.disabled = !baseline || !detectedValues.size;
        valueButton.textContent = showValues ? "Masquer les valeurs originales" : "Afficher les valeurs originales";
        valueButton.setAttribute("aria-pressed", String(showValues));
        undo.disabled = !baseline || !history.length;
        redo.disabled = !baseline || !future.length;
        restore.disabled = !baseline;
        mode.disabled = !baseline;

        mode.value = strict ? "strict" : "flexible";

        undo.textContent = "Annuler la derniere modification";

        toggle.setAttribute(
            "aria-pressed", String(enabled)
        );

        toggle.textContent = enabled
            ? "Terminer le masquage manuel"
            : "Ajouter un masquage manuel";

        canvas.classList.toggle(
            "manual-active", enabled
        );

        const previousScroll = list.scrollTop;
        list.replaceChildren();
        editor.replaceChildren();

        for (const mask of masks) {

            const row = el("div", "", list);
            row.className = "mask-row";

            if (mask.id === selected) {
                row.classList.add("mask-selected");
            }

            const label = displayType(mask.type)
                + (showValues && detectedValues.has(mask.id) ? " : " + detectedValues.get(mask.id) : "")
                + (mask.active ? "" : mask.exportAllowed && !strict ? " (Visible autorisé)" : " (Retiré)");

            const selectButton = button(label, row, () => {
                selectMask(mask.id);
            });
            selectButton.className = "mask-label";
            selectButton.setAttribute("aria-pressed", String(mask.id === selected));

            const action = button(
                mask.active ? "Retirer" : "Restaurer",
                row,
                () => setActive(mask.id, !mask.active)
            );

            action.disabled =
                mask.active && !canEdit(mask);
        }

        list.scrollTop = previousScroll;
        const mask = masks.find(
            m => m.id === selected
        );

        showSelection(mask);
        if (!mask) return;

        el(
            "h4",
            "Modifier le masque #" + mask.id,
            editor
        );

        const fields = {};

        const values = {
            x: mask.bbox.x0,
            y: mask.bbox.y0,
            largeur: mask.bbox.x1 - mask.bbox.x0,
            hauteur: mask.bbox.y1 - mask.bbox.y0
        };

        for (const [key, value] of Object.entries(values)) {

            const label = el("label", key + " : ", editor);
            const input = el("input", "", label);

            input.type = "number";
            input.step = "1";
            input.min = "0";
            input.value = String(value);

            input.disabled = !canEdit(mask);

            fields[key] = input;
        }

        const apply = button(
            "Appliquer position et dimensions",
            editor,
            () => {

                if (!canEdit(mask)) return;

                const x = fields.x.valueAsNumber;
                const y = fields.y.valueAsNumber;
                const w = fields.largeur.valueAsNumber;
                const h = fields.hauteur.valueAsNumber;

                if (![x,y,w,h].every(Number.isSafeInteger) ||
                    x < 0 || y < 0 ||
                    w < 2 || h < 2 ||
                    x + w > canvas.width ||
                    y + h > canvas.height) {

                    info.textContent =
                        "Coordonnees invalides.";

                    return;
                }

                if (!confirmChange(mask)) return;

                checkpoint();

                mask.bbox = {
                    x0: x,
                    y0: y,
                    x1: x + w,
                    y1: y + h
                };

                refresh();
            }
        );

        apply.disabled = !canEdit(mask);
    }

    mode.addEventListener("change", () => {

        cancelDrag();

        if (mode.value === "flexible") {

            if (!window.confirm(
                "Le mode flexible autorise la " +
                "revelation volontaire des noms, prenoms et e-mails. " +
                "Les secrets critiques et autres données restent bloqués. Continuer ?"
            )) {

                controls();
                return;
            }

            strict = false;

        } else {

            strict = true;

            const manualMasks = masks.filter(
                m => m.source === "manual"
            );

            masks = [
                ...clone(automatic),
                ...manualMasks
            ];
        }

        history = [];
        future = [];
        selected = null;

        refresh();
    });

    function point(event) {

        const rect = canvas.getBoundingClientRect();

        return {
            x: Math.max(0, Math.min(
                canvas.width,
                (event.clientX - rect.left) *
                canvas.width / rect.width
            )),

            y: Math.max(0, Math.min(
                canvas.height,
                (event.clientY - rect.top) *
                canvas.height / rect.height
            ))
        };
    }

    function box(a, b) {

        return {
            x0: Math.floor(Math.min(a.x, b.x)),
            y0: Math.floor(Math.min(a.y, b.y)),
            x1: Math.ceil(Math.max(a.x, b.x)),
            y1: Math.ceil(Math.max(a.y, b.y))
        };
    }

    toggle.addEventListener("click", () => {

        if (!baseline) return;

        cancelDrag();

        enabled = !enabled;
        selected = null;

        render();
        controls();
    });

    undo.addEventListener("click", undoAction);

    canvas.addEventListener("pointerdown", event => {

        if (!baseline ||
            pointerId !== null ||
            event.button !== 0) return;

        const p = point(event);

        if (!enabled) {

            const found = [...masks].reverse().find(m =>
                m.active &&
                p.x >= m.bbox.x0 &&
                p.x < m.bbox.x1 &&
                p.y >= m.bbox.y0 &&
                p.y < m.bbox.y1
            );

            if (found) selectMask(found.id);

            return;
        }

        if (masks.length >= 10000) return;

        event.preventDefault();

        start = p;
        pointerId = event.pointerId;

        canvas.setPointerCapture(pointerId);
    });

    canvas.addEventListener("pointermove", event => {

        if (!start ||
            event.pointerId !== pointerId) return;

        event.preventDefault();

        render(box(start, point(event)));
    });

    canvas.addEventListener("pointerup", event => {

        if (!start ||
            event.pointerId !== pointerId) return;

        const region = box(start, point(event));

        cancelDrag();

        if (region.x1 - region.x0 >= 2 &&
            region.y1 - region.y0 >= 2) {

            checkpoint();

            masks.push({
                id: nextId++,
                source: "manual",
                type: "MANUEL",
                active: true,
                bbox: region
            });
        }

        refresh();
    });

    function cancel(event) {

        if (event.pointerId !== pointerId) return;

        cancelDrag();
        render();
    }

    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("lostpointercapture", cancel);

    function reset() {

        cancelDrag();

        baseline?.data.fill(0);

        baseline = null;
        automatic = [];
        masks = [];
        history = [];
        future = [];
        selected = null;
        enabled = false;
        strict = true;
        nextId = 1;
        detectedValues.clear();
        showValues = true;

        info.textContent = "";
        count.textContent = "0";

        controls();
    }

    function prepare(originalCanvas, regions) {

        reset();

        baseline = originalCanvas.getContext("2d")
            .getImageData(
                0, 0,
                originalCanvas.width,
                originalCanvas.height
            );

        automatic = regions.map(region => {
            const id = nextId++;
            if (typeof region.value === "string" && region.value) detectedValues.set(id, region.value);
            return {
            id,
            source: "automatic",
            type: region.type,
            types: [...(region.types || [region.type])],
            severity: region.severity,
            active: true,
            bbox: clone(region.bbox)
        }; });

        masks = clone(automatic);

        refresh();
    }

    controls();

    return {
        prepare,
        reset,

        getAuthorizedExceptions() {
            if (strict) return [];
            if (pointerId !== null) throw new Error("MASK_EDIT_IN_PROGRESS");
            return masks.filter(mask => mask.source === "automatic" && !mask.active && mask.exportAllowed)
                .map(mask => {
                    const original = automatic.find(item => item.id === mask.id);
                    if (!original || !contactFamily(original)) return null;
                    const value = detectedValues.get(mask.id);
                    if (!value) return null;
                    return {...clone(original), value};
                }).filter(Boolean);
        },

        getActiveRegions() {

            if (pointerId !== null) {
                throw new Error("MASK_EDIT_IN_PROGRESS");
            }

            return masks
                .filter(mask => mask.active)
                .map(mask => clone(mask.bbox));
        }
    };
}