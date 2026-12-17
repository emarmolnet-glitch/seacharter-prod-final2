/**
 * Cargo Visual AI Module (Carga Visual · IA)
 * 
 * Auto-selección de grúa y SWL en Sección 2:
 * - Lee `gearSelection` y `recommendedMinCraneSwlMT` desde `cargoVisualAnalysis`.
 * - Selecciona automáticamente el botón correspondiente de `MÉTODO CARGA POL` y `MÉTODO DESCARGA POD`
 *   (Grúa Barco vs Grúa Portuaria) sin sobrescribir cambios manuales del usuario.
 * - Si viene `recommendedMinCraneSwlMT` y el valor actual de `SWL GRÚA` es inferior a `unitWeightMT + tara`,
 *   lo actualiza (respetando manual overrides) y muestra `craneSwlWarning` como aviso ámbar discreto.
 * 
 * Semáforo de confianza y confirmación en 1 clic:
 * - Si `confidence === "HIGH"` y `needsUserConfirmation === false`: indicador verde discreto en la tarjeta `CARGA VISUAL · IA`.
 * - Si `needsUserConfirmation === true` (`confidence` es `"MEDIUM"` o `"LOW"`):
 *   - Resalta con borde ámbar suave los campos auto-rellenados (`Categoría`, `Producto`, `Método de carga`).
 *   - Muestra dentro de la tarjeta `CARGA VISUAL · IA` del sidebar el botón compacto `"Confirmar y memorizar"`
 *     que limpia el estado ámbar en 1 clic y persiste el precedente en DataBridge.
 */

// Tracking de modificaciones manuales del usuario para no sobrescribir sus decisiones
export const userManualOverrides = {
    category: false,
    product: false,
    method_pol: false,
    method_pod: false,
    swl_pol: false,
    swl_pod: false,
    unit_weight: false,
    length: false,
    width: false,
    height: false
};

let currentVisualAnalysis = null;
let currentVisualImages = [];
let isApplyingProgrammaticChanges = false;
let activeLightboxIndex = 0;
let currentLightboxZoom = 1;

/**
 * Resuelve la etiqueta de método apropiada según la selección de grúa y las opciones permitidas
 */
export function resolveGearMethodLabel(gearSelection, allowedLabels = []) {
    if (!gearSelection || !allowedLabels.length) return '';
    const gearNorm = String(gearSelection).trim().toLowerCase();

    // 1. Coincidencia exacta de etiqueta completa
    const exactMatch = allowedLabels.find(label => label.toLowerCase() === gearNorm);
    if (exactMatch) return exactMatch;

    // 2. Coincidencia por "Grúa Portuaria" / "Gearless" / "Port crane" / "Shore"
    const isPortCrane = gearNorm.includes('portuaria') || 
                        gearNorm.includes('puerto') || 
                        gearNorm.includes('gearless') || 
                        gearNorm.includes('port') || 
                        gearNorm.includes('shore') || 
                        gearNorm.includes('tierra');

    // 3. Coincidencia por "Grúa Barco" / "Geared" / "Ship crane"
    const isShipCrane = gearNorm.includes('barco') || 
                        gearNorm.includes('buque') || 
                        gearNorm.includes('geared') || 
                        gearNorm.includes('ship') || 
                        gearNorm.includes('onboard');

    if (isPortCrane) {
        const found = allowedLabels.find(label => label.includes('Grúa Portuaria') || label.includes('Portuaria'));
        if (found) return found;
    }

    if (isShipCrane) {
        const found = allowedLabels.find(label => label.includes('Grúa Barco') || label.includes('Barco'));
        if (found) return found;
    }

    // 4. Búsqueda por subcadena
    return allowedLabels.find(label => label.toLowerCase().includes(gearNorm)) || '';
}

/**
 * Mapea una etiqueta legible de método a su valor de formulario interno
 */
export function getMethodValueForLabel(label = '') {
    if (typeof window !== 'undefined' && window.METHOD_VALUE_BY_LABEL && window.METHOD_VALUE_BY_LABEL[label]) {
        return window.METHOD_VALUE_BY_LABEL[label];
    }
    const map = {
        'Cinta Transportadora': 'cinta_transportadora',
        'Bombas Neumáticas': 'bombas_neumaticas',
        'Grúa Portuaria 30MT': 'grua_portuaria_30mt',
        'Cuchara (Grab) - Grúa Barco': 'cuchara_grab',
        'Cuchara (Grab) - Grúa Portuaria': 'cuchara_portuaria',
        'Big Bags - Grúa Barco': 'big_bags_barco',
        'Big Bags - Grúa Portuaria': 'big_bags_portuaria',
        'Hierro/Acero - Grúa Barco': 'hierro_acero_barco',
        'Hierro/Acero - Grúa Portuaria': 'hierro_acero_portuaria',
        'Paletizado - Grúa Barco': 'paletizado_barco',
        'Paletizado - Grúa Portuaria': 'paletizado_portuaria',
        'Semirremolque Neumático': 'camion_tolva'
    };
    if (map[label]) return map[label];
    if (label.includes('Hierro') || label.includes('Acero')) {
        return label.includes('Portuaria') ? 'hierro_acero_portuaria' : 'hierro_acero_barco';
    }
    if (label.includes('Big Bags')) {
        return label.includes('Portuaria') ? 'big_bags_portuaria' : 'big_bags_barco';
    }
    if (label.includes('Paletizado')) {
        return label.includes('Portuaria') ? 'paletizado_portuaria' : 'paletizado_barco';
    }
    if (label.includes('Cuchara') || label.includes('Grab')) {
        return label.includes('Portuaria') ? 'cuchara_portuaria' : 'cuchara_grab';
    }
    if (label.includes('Portuaria')) return 'hierro_acero_portuaria';
    return 'hierro_acero_barco';
}

/**
 * Obtiene las etiquetas de métodos permitidos para un lado (pol/pod) según la categoría activa
 */
export function getAllowedMethodLabels(side = 'pol') {
    if (typeof document === 'undefined') return [];
    const containerId = side === 'pod' ? 'pills_metodo_descarga' : 'pills_metodo_carga';
    const container = document.getElementById(containerId);
    if (container && typeof container.querySelectorAll === 'function') {
        const buttons = Array.from(container.querySelectorAll('button[data-method-label]'));
        if (buttons.length > 0) {
            return buttons.map(b => b.getAttribute('data-method-label')).filter(Boolean);
        }
    }

    // Fallback a matriz de equipamiento global si existe
    const categoryEl = document.getElementById('cargo-type');
    const category = categoryEl?.value || '';
    if (typeof window !== 'undefined' && window.equipmentMatrix && window.equipmentMatrix[category]) {
        return window.equipmentMatrix[category];
    }

    return [
        'Cuchara (Grab) - Grúa Barco',
        'Cuchara (Grab) - Grúa Portuaria',
        'Cinta Transportadora',
        'Bombas Neumáticas',
        'Big Bags - Grúa Barco',
        'Big Bags - Grúa Portuaria',
        'Paletizado - Grúa Barco',
        'Paletizado - Grúa Portuaria',
        'Hierro/Acero - Grúa Barco',
        'Hierro/Acero - Grúa Portuaria'
    ];
}

/**
 * Aplica o remueve el resalte ámbar suave a los campos auto-rellenados
 */
export function setFieldAmberHighlight(elementOrId, apply = true) {
    if (typeof document === 'undefined') return;
    const el = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
    if (!el) return;

    if (apply) {
        el.classList.add('visual-cargo-amber-highlight');
        el.setAttribute('data-visual-ai-unconfirmed', 'true');
    } else {
        el.classList.remove('visual-cargo-amber-highlight');
        el.removeAttribute('data-visual-ai-unconfirmed');
    }
}

/**
 * Aplica el resalte ámbar a todos los campos autohidratados por la detección visual
 */
export function highlightUnconfirmedFields() {
    setFieldAmberHighlight('cargo-type', true);
    setFieldAmberHighlight('cargo-product', true);
    setFieldAmberHighlight('pills_metodo_carga', true);
    setFieldAmberHighlight('pills_metodo_descarga', true);
    setFieldAmberHighlight('metodo_carga', true);
    setFieldAmberHighlight('metodo_descarga_pod', true);
}

/**
 * Limpia el estado ámbar de todos los campos autohidratados
 */
export function clearAllAmberHighlights() {
    setFieldAmberHighlight('cargo-type', false);
    setFieldAmberHighlight('cargo-product', false);
    setFieldAmberHighlight('pills_metodo_carga', false);
    setFieldAmberHighlight('pills_metodo_descarga', false);
    setFieldAmberHighlight('metodo_carga', false);
    setFieldAmberHighlight('metodo_descarga_pod', false);
}

/**
 * Actualiza o muestra el aviso ámbar discreto craneSwlWarning
 */
export function updateCraneSwlWarning(side = 'pol', show = true, details = {}) {
    if (typeof document === 'undefined') return;
    const warningId = side === 'pod' ? 'craneSwlWarning-pod' : 'craneSwlWarning';
    let warningEl = document.getElementById(warningId);

    if (!warningEl && show) {
        const swlInputId = side === 'pod' ? 'gruas-swl-pod' : 'gruas-swl-pol';
        const swlInput = document.getElementById(swlInputId);
        if (swlInput && swlInput.parentNode) {
            warningEl = document.createElement('div');
            warningEl.id = warningId;
            warningEl.className = 'craneSwlWarning mt-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded px-1.5 py-0.5 flex items-center gap-1';
            warningEl.setAttribute('role', 'alert');
            swlInput.parentNode.appendChild(warningEl);
        }
    }

    if (warningEl) {
        if (show) {
            const { recommendedSwl, minRequired, customWarningText } = details;
            let msg = customWarningText || '⚠️ SWL inferior a carga + accesorio';
            if (!customWarningText) {
                if (recommendedSwl && minRequired) {
                    msg = `⚠️ SWL recomendado: ${recommendedSwl} MT (Mín. requerido: ${Number(minRequired).toFixed(1)} MT)`;
                } else if (recommendedSwl) {
                    msg = `⚠️ SWL recomendado: ${recommendedSwl} MT`;
                }
            }
            warningEl.innerHTML = `<span>${msg}</span>`;
            warningEl.classList.remove('hidden');
            warningEl.style.display = 'flex';
        } else {
            warningEl.classList.add('hidden');
            warningEl.style.display = 'none';
        }
    }
}

/**
 * Mapeo de photoContext a etiquetas claras en español
 */
export const PHOTO_CONTEXT_LABELS = Object.freeze({
    WAREHOUSE_FACTORY_QUARRY: "Fábrica / cantera / almacén",
    VESSEL_OR_PORT_OPS: "Operativa / bodega",
    TRUCK_OR_TRANSIT: "Camión / tránsito",
    CATALOG_OR_STUDIO: "Catálogo",
});

export function formatPhotoContext(rawContext) {
    if (!rawContext) return '';
    const key = String(rawContext).trim().toUpperCase();
    if (PHOTO_CONTEXT_LABELS[key]) return PHOTO_CONTEXT_LABELS[key];
    if (key.includes('FACTORY') || key.includes('QUARRY') || key.includes('WAREHOUSE')) {
        return 'Fábrica / cantera / almacén';
    }
    if (key.includes('PORT_OPS') || key.includes('VESSEL') || key.includes('BODEGA')) {
        return 'Operativa / bodega';
    }
    if (key.includes('TRUCK') || key.includes('TRANSIT')) {
        return 'Camión / tránsito';
    }
    if (key.includes('CATALOG') || key.includes('STUDIO')) {
        return 'Catálogo';
    }
    return rawContext;
}

/**
 * Abre el Lightbox ampliado de la imagen en document.body
 */
export function openCargoVisualLightbox(index = 0) {
    if (typeof document === 'undefined' || !currentVisualImages.length) return;

    activeLightboxIndex = Math.max(0, Math.min(index, currentVisualImages.length - 1));
    currentLightboxZoom = 1;

    let lightbox = document.getElementById('cargo-visual-lightbox');
    if (!lightbox) {
        lightbox = document.createElement('div');
        lightbox.id = 'cargo-visual-lightbox';
        lightbox.className = 'fixed top-0 left-0 right-0 bottom-16 z-40 bg-slate-200/90 backdrop-blur-sm flex flex-col items-center justify-between p-4 select-none';
        document.body.appendChild(lightbox);
    }

    renderLightboxContent(lightbox);

    // Cierre con tecla Escape y flechas
    const handleKeydown = (e) => {
        if (e.key === 'Escape') {
            closeCargoVisualLightbox();
            window.removeEventListener('keydown', handleKeydown);
        } else if (e.key === 'ArrowLeft') {
            if (activeLightboxIndex > 0) {
                activeLightboxIndex--;
                currentLightboxZoom = 1;
                renderLightboxContent(lightbox);
            }
        } else if (e.key === 'ArrowRight') {
            if (activeLightboxIndex < currentVisualImages.length - 1) {
                activeLightboxIndex++;
                currentLightboxZoom = 1;
                renderLightboxContent(lightbox);
            }
        }
    };
    window.addEventListener('keydown', handleKeydown);
    lightbox._keydownHandler = handleKeydown;
}

/**
 * Cierra el Lightbox ampliado
 */
export function closeCargoVisualLightbox() {
    if (typeof document === 'undefined') return;
    const lightbox = document.getElementById('cargo-visual-lightbox');
    if (lightbox) {
        if (lightbox._keydownHandler) {
            window.removeEventListener('keydown', lightbox._keydownHandler);
        }
        lightbox.remove();
    }
}

/**
 * Renderiza el contenido interno del Lightbox
 */
function renderLightboxContent(lightbox) {
    if (!lightbox || !currentVisualImages.length) return;
    const currentImg = currentVisualImages[activeLightboxIndex] || currentVisualImages[0];
    const imgSrc = currentImg.url || currentImg.dataUrl || currentImg.src || currentImg;
    const imgName = currentImg.name || `Imagen ${activeLightboxIndex + 1}`;
    const total = currentVisualImages.length;
    const analysis = currentVisualAnalysis || {};

    const dims = analysis.dimensionsM || analysis.dimensions || {};
    const dimsStr = dims.length ? `${dims.length}×${dims.width}×${dims.height} m` : '';
    const weightStr = analysis.unitWeightMT ? `${analysis.unitWeightMT} MT/ud` : '';
    const specsStr = [dimsStr, weightStr].filter(Boolean).join(' · ');

    const isVerified = analysis.sourceMode === 'PACKING_LIST_VERIFIED' || analysis.origin === 'PACKING_LIST_VERIFIED';
    const originBadgeHtml = isVerified
        ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">Verificado · Packing List</span>'
        : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">Estimado IA · Confirmar Packing List</span>';

    const ocrHtml = analysis.ocrDetectedMarkings 
        ? `<div class="text-[11px] text-slate-800 font-mono bg-slate-50 px-2 py-1 rounded border border-slate-200 mt-1">🏷️ OCR: ${analysis.ocrDetectedMarkings}</div>`
        : '';

    lightbox.innerHTML = `
        <!-- Barra superior clara de alto contraste -->
        <div class="w-full max-w-4xl flex items-center justify-between bg-white text-slate-900 px-4 py-2 rounded-lg border border-slate-300 shadow-md">
            <div class="flex items-center gap-3">
                <span class="text-xs font-black text-sky-700 uppercase tracking-wider">CARGA VISUAL · IA</span>
                <span class="text-xs text-slate-700 font-semibold truncate max-w-xs">${imgName}</span>
                ${total > 1 ? `<span class="text-[10px] bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full font-bold">${activeLightboxIndex + 1} / ${total}</span>` : ''}
            </div>
            <div class="flex items-center gap-2">
                <div class="flex items-center gap-1 bg-slate-100 rounded-lg p-0.5 border border-slate-300">
                    <button type="button" id="btn-lightbox-zoom-out" class="px-2 py-1 text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-200 rounded transition cursor-pointer" title="Reducir zoom">-</button>
                    <button type="button" id="btn-lightbox-zoom-reset" class="px-2 py-1 text-xs font-bold text-sky-700 hover:text-sky-900 hover:bg-slate-200 rounded transition cursor-pointer" title="Restablecer 100%">100%</button>
                    <button type="button" id="btn-lightbox-zoom-in" class="px-2 py-1 text-xs font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-200 rounded transition cursor-pointer" title="Aumentar zoom">+</button>
                </div>
                <button type="button" id="btn-lightbox-close" class="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-sm font-bold transition cursor-pointer" title="Cerrar (Esc)">✕</button>
            </div>
        </div>

        <!-- Área central con visor -->
        <div id="lightbox-image-viewport" class="relative flex-1 w-full flex items-center justify-center overflow-hidden my-2 cursor-grab">
            ${total > 1 && activeLightboxIndex > 0 ? `
                <button type="button" id="btn-lightbox-prev" class="absolute left-4 z-10 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-slate-800 flex items-center justify-center text-lg border border-slate-300 shadow-md transition cursor-pointer">❮</button>
            ` : ''}

            <img id="lightbox-img" src="${imgSrc}" alt="${imgName}" class="max-w-[85vw] max-h-[65vh] object-contain transition-transform duration-100 ease-out rounded-lg shadow-xl border border-slate-300/80 bg-white" style="transform: scale(${currentLightboxZoom});">

            ${total > 1 && activeLightboxIndex < total - 1 ? `
                <button type="button" id="btn-lightbox-next" class="absolute right-4 z-10 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-slate-800 flex items-center justify-center text-lg border border-slate-300 shadow-md transition cursor-pointer">❯</button>
            ` : ''}
        </div>

        <!-- Pie claro de metadatos y OCR -->
        <div class="w-full max-w-4xl bg-white border border-slate-300 shadow-md rounded-lg p-3 text-slate-900">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                    ${originBadgeHtml}
                    ${specsStr ? `<span class="text-xs font-bold text-slate-800">📐 ${specsStr}</span>` : ''}
                </div>
                ${analysis.photoContext ? `<span class="text-[11px] text-slate-600 font-medium italic">📸 ${formatPhotoContext(analysis.photoContext)}</span>` : ''}
            </div>
            ${ocrHtml}
        </div>
    `;

    // Conectar eventos de controles
    document.getElementById('btn-lightbox-close')?.addEventListener('click', closeCargoVisualLightbox);
    document.getElementById('lightbox-image-viewport')?.addEventListener('click', (e) => {
        if (e.target.id === 'lightbox-image-viewport') closeCargoVisualLightbox();
    });

    document.getElementById('btn-lightbox-zoom-in')?.addEventListener('click', () => {
        currentLightboxZoom = Math.min(3.0, currentLightboxZoom + 0.25);
        updateLightboxZoom();
    });
    document.getElementById('btn-lightbox-zoom-out')?.addEventListener('click', () => {
        currentLightboxZoom = Math.max(0.5, currentLightboxZoom - 0.25);
        updateLightboxZoom();
    });
    document.getElementById('btn-lightbox-zoom-reset')?.addEventListener('click', () => {
        currentLightboxZoom = 1.0;
        updateLightboxZoom();
    });

    const viewport = document.getElementById('lightbox-image-viewport');
    if (viewport) {
        viewport.addEventListener('wheel', (e) => {
            e.preventDefault();
            if (e.deltaY < 0) {
                currentLightboxZoom = Math.min(3.0, currentLightboxZoom + 0.15);
            } else {
                currentLightboxZoom = Math.max(0.5, currentLightboxZoom - 0.15);
            }
            updateLightboxZoom();
        }, { passive: false });
    }

    document.getElementById('btn-lightbox-prev')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeLightboxIndex > 0) {
            activeLightboxIndex--;
            currentLightboxZoom = 1;
            renderLightboxContent(lightbox);
        }
    });

    document.getElementById('btn-lightbox-next')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeLightboxIndex < total - 1) {
            activeLightboxIndex++;
            currentLightboxZoom = 1;
            renderLightboxContent(lightbox);
        }
    });
}

function updateLightboxZoom() {
    const img = document.getElementById('lightbox-img');
    if (img) {
        img.style.transform = `scale(${currentLightboxZoom})`;
    }
}

/**
 * Actualiza la tarjeta CARGA VISUAL · IA en el sidebar
 */
export function updateCargoVisualSidebarCard(analysis = currentVisualAnalysis, options = {}) {
    if (typeof document === 'undefined') return;

    const card = document.getElementById('cargo-visual-sidebar-card');
    if (!card) return;

    // Si no hay análisis ni fotos adjuntas, ocultar la tarjeta completamente
    const hasAnalysis = Boolean(analysis && (analysis.category || analysis.cargoCategory || analysis.product || analysis.specificProduct || analysis.gearSelection));
    const hasImages = Boolean((options.images && options.images.length) || (currentVisualImages && currentVisualImages.length));

    if (!hasAnalysis && !hasImages) {
        card.classList.add('hidden');
        card.style.display = 'none';
        return;
    }

    // Mostrar automáticamente la tarjeta
    card.classList.remove('hidden');
    card.style.display = 'flex';

    if (options.images && options.images.length) {
        currentVisualImages = options.images;
    }

    const badge = document.getElementById('visual-cargo-confidence-badge');
    const detectedInfo = document.getElementById('visual-cargo-detected-info');
    const gearInfo = document.getElementById('visual-cargo-gear-info');
    const confirmBtn = document.getElementById('btn-confirm-visual-cargo');
    const compactDot = document.getElementById('visual-cargo-compact-dot');

    const normConfidence = String(analysis?.confidence || 'HIGH').toUpperCase();
    const isHighNoConfirm = normConfidence === 'HIGH' && analysis?.needsUserConfirmation === false;
    const isPendingConfirmation = Boolean(analysis?.needsUserConfirmation);

    // 1. Semáforo de confianza
    if (badge) {
        badge.classList.remove('hidden');
        if (isHighNoConfirm) {
            badge.className = 'confidence-indicator sidebar-text text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-700 inline-flex items-center gap-1';
            badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span><span>Alta (HIGH)</span>';
        } else {
            badge.className = 'confidence-indicator sidebar-text text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-800 inline-flex items-center gap-1';
            badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"></span><span>${normConfidence}</span>`;
        }
    }

    // Mantener explícitamente clases absolute -top-0.5 -right-0.5 en el dot compacto
    if (compactDot) {
        compactDot.className = isHighNoConfirm
            ? 'w-2 h-2 rounded-full bg-emerald-500 shrink-0 absolute -top-0.5 -right-0.5'
            : 'w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0 absolute -top-0.5 -right-0.5';
    }

    // 2. Información del análisis y cotas
    const productLabel = analysis?.specificProduct || analysis?.cargoName || analysis?.product || analysis?.commodity || 'Carga detectada';
    const categoryLabel = (analysis?.cargoCategory || analysis?.category) ? ` • ${analysis.cargoCategory || analysis.category}` : '';
    if (detectedInfo) {
        detectedInfo.textContent = `${productLabel}${categoryLabel}`;
    }

    // Cotas y peso deducidos
    const dims = analysis?.dimensionsM || analysis?.dimensions || {};
    const len = dims.length ?? dims.lengthM ?? dims.largo ?? 0;
    const wid = dims.width ?? dims.widthM ?? dims.ancho ?? 0;
    const hgt = dims.height ?? dims.heightM ?? dims.alto ?? 0;
    const unitWt = analysis?.unitWeightMT ?? analysis?.unitWeight ?? 0;
    const tiers = analysis?.tiers || 2;

    const specsText = (len > 0 && wid > 0) 
        ? `${len.toFixed(2)} × ${wid.toFixed(2)} × ${hgt.toFixed(2)} m · ${unitWt.toFixed(1)} MT/ud · ${tiers} Tiers`
        : (unitWt > 0 ? `${unitWt.toFixed(1)} MT/ud` : '');

    let specsEl = document.getElementById('visual-cargo-specs-info');
    if (!specsEl && detectedInfo?.parentNode) {
        specsEl = document.createElement('div');
        specsEl.id = 'visual-cargo-specs-info';
        specsEl.className = 'text-[10px] font-bold text-slate-800 mt-0.5';
        if (typeof detectedInfo.parentNode.insertBefore === 'function') {
            detectedInfo.parentNode.insertBefore(specsEl, detectedInfo.nextSibling);
        } else if (typeof detectedInfo.parentNode.appendChild === 'function') {
            detectedInfo.parentNode.appendChild(specsEl);
        }
    }
    if (specsEl) specsEl.textContent = specsText;

    // Badges de origen y memoria
    let badgesContainer = document.getElementById('visual-cargo-badges-row');
    if (!badgesContainer && specsEl?.parentNode) {
        badgesContainer = document.createElement('div');
        badgesContainer.id = 'visual-cargo-badges-row';
        badgesContainer.className = 'flex flex-wrap items-center gap-1 mt-1';
        if (typeof specsEl.parentNode.insertBefore === 'function') {
            specsEl.parentNode.insertBefore(badgesContainer, specsEl.nextSibling);
        } else if (typeof specsEl.parentNode.appendChild === 'function') {
            specsEl.parentNode.appendChild(badgesContainer);
        }
    }

    const isVerifiedOrigin = analysis?.sourceMode === 'PACKING_LIST_VERIFIED' || analysis?.origin === 'PACKING_LIST_VERIFIED';
    if (badgesContainer) {
        badgesContainer.innerHTML = `
            <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${isVerifiedOrigin ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'}">
                ${isVerifiedOrigin ? 'Verificado · Packing List' : 'Estimado IA · Confirmar Packing List'}
            </span>
            ${analysis?.memoryHit ? '<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">⚡ Memoria Core</span>' : ''}
        `;
    }

    // Etiqueta de photoContext y OCR
    let contextEl = document.getElementById('visual-cargo-context-info');
    if (!contextEl && badgesContainer?.parentNode) {
        contextEl = document.createElement('div');
        contextEl.id = 'visual-cargo-context-info';
        contextEl.className = 'text-[9.5px] text-slate-500 italic mt-0.5';
        if (typeof badgesContainer.parentNode.insertBefore === 'function') {
            badgesContainer.parentNode.insertBefore(contextEl, badgesContainer.nextSibling);
        } else if (typeof badgesContainer.parentNode.appendChild === 'function') {
            badgesContainer.parentNode.appendChild(contextEl);
        }
    }
    if (contextEl) {
        const formattedContext = formatPhotoContext(analysis?.photoContext);
        contextEl.textContent = formattedContext ? `📸 ${formattedContext}` : '';
    }

    let ocrEl = document.getElementById('visual-cargo-ocr-info');
    if (!ocrEl && contextEl?.parentNode) {
        ocrEl = document.createElement('div');
        ocrEl.id = 'visual-cargo-ocr-info';
        ocrEl.className = 'text-[9px] font-mono text-slate-600 bg-slate-100 px-1 py-0.5 rounded border border-slate-200 truncate mt-0.5';
        if (typeof contextEl.parentNode.insertBefore === 'function') {
            contextEl.parentNode.insertBefore(ocrEl, contextEl.nextSibling);
        } else if (typeof contextEl.parentNode.appendChild === 'function') {
            contextEl.parentNode.appendChild(ocrEl);
        }
    }
    if (ocrEl) {
        if (analysis?.ocrDetectedMarkings) {
            ocrEl.textContent = `🏷️ ${analysis.ocrDetectedMarkings}`;
            ocrEl.classList.remove('hidden');
        } else {
            ocrEl.classList.add('hidden');
        }
    }

    // Miniatura de foto adjunta
    let thumbContainer = document.getElementById('visual-cargo-thumb-container');
    if (!thumbContainer) {
        thumbContainer = document.createElement('div');
        thumbContainer.id = 'visual-cargo-thumb-container';
        thumbContainer.className = 'relative w-full h-24 mt-1.5 rounded-md overflow-hidden border border-slate-200 group cursor-pointer bg-slate-900/10';
        const cardBody = document.getElementById('visual-cargo-card-body');
        if (cardBody && typeof cardBody.insertBefore === 'function') {
            cardBody.insertBefore(thumbContainer, cardBody.firstChild);
        } else if (cardBody && typeof cardBody.appendChild === 'function') {
            cardBody.appendChild(thumbContainer);
        }
    }

    if (currentVisualImages.length > 0) {
        thumbContainer.classList.remove('hidden');
        const firstImg = currentVisualImages[0];
        const src = firstImg.url || firstImg.dataUrl || firstImg.src || firstImg;
        thumbContainer.innerHTML = `
            <img src="${src}" alt="Foto de carga" class="w-full h-full object-cover transition duration-150 group-hover:scale-105">
            <div class="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                <span class="text-white bg-black/60 px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1">🔍 Ampliar</span>
            </div>
            ${currentVisualImages.length > 1 ? `<span class="absolute top-1 right-1 bg-black/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full">1/${currentVisualImages.length}</span>` : ''}
        `;
        thumbContainer.onclick = () => openCargoVisualLightbox(0);
    } else {
        thumbContainer.classList.add('hidden');
    }

    // Botón directo hacia H18
    let gotoH18Btn = document.getElementById('btn-goto-h18-cargo-plan');
    if (!gotoH18Btn) {
        gotoH18Btn = document.createElement('button');
        gotoH18Btn.type = 'button';
        gotoH18Btn.id = 'btn-goto-h18-cargo-plan';
        gotoH18Btn.className = 'w-full mt-1.5 px-2 py-1 text-[11px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded shadow-xs transition-colors flex items-center justify-center gap-1 cursor-pointer';
        gotoH18Btn.innerHTML = '<i class="fa-solid fa-boxes-stacked text-teal-600"></i><span>Ver en Cargo Plan / 3D</span>';
        gotoH18Btn.onclick = () => {
            if (currentVisualAnalysis && typeof window !== 'undefined') {
                window.cargoVisualAnalysis = currentVisualAnalysis;
                if (window.State) window.State.cargoVisualAnalysis = currentVisualAnalysis;
                // Propagar visualArchetype3D, requiresDunnage y requiresLashing a H18
                if (window.stowageH18Manager) {
                    if (currentVisualAnalysis.visualArchetype3D) {
                        window.stowageH18Manager.visualArchetype3D = currentVisualAnalysis.visualArchetype3D;
                    }
                    if (currentVisualAnalysis.requiresDunnage !== undefined) {
                        window.stowageH18Manager.requiresDunnage = currentVisualAnalysis.requiresDunnage;
                    }
                    if (currentVisualAnalysis.requiresLashing !== undefined) {
                        window.stowageH18Manager.requiresLashing = currentVisualAnalysis.requiresLashing;
                    }
                }
            }
            if (typeof window.openStowagePlanH18View === 'function') {
                window.openStowagePlanH18View();
            }
        };
        const actionsContainer = document.getElementById('visual-cargo-actions-container');
        if (actionsContainer) actionsContainer.appendChild(gotoH18Btn);
    }

    if (gearInfo) {
        if (analysis?.gearSelection || analysis?.recommendedMinCraneSwlMT) {
            gearInfo.classList.remove('hidden');
            const gearTxt = analysis.gearSelection ? `Equipo: ${analysis.gearSelection}` : '';
            const swlTxt = analysis.recommendedMinCraneSwlMT ? ` • SWL mín: ${analysis.recommendedMinCraneSwlMT} MT` : '';
            gearInfo.textContent = `${gearTxt}${swlTxt}`;
        } else {
            gearInfo.classList.add('hidden');
        }
    }

    // 3. Botón "Confirmar y memorizar"
    if (confirmBtn) {
        confirmBtn.innerHTML = `
            <svg class="w-3.5 h-3.5 text-amber-700 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>Confirmar y memorizar</span>
        `;
        if (isPendingConfirmation) {
            confirmBtn.classList.remove('hidden');
            confirmBtn.style.display = 'flex';
        } else {
            confirmBtn.classList.add('hidden');
            confirmBtn.style.display = 'none';
        }
    }

    // Asegurar visibilidad del cuerpo si el sidebar está expandido
    const cardBody = document.getElementById('visual-cargo-card-body');
    if (cardBody) {
        const sidebar = document.getElementById('app-navigation-sidebar');
        const isExpanded = sidebar ? sidebar.classList.contains('is-expanded') : false;
        if (isExpanded) {
            cardBody.classList.remove('hidden');
            cardBody.style.display = 'flex';
        }
    }
}

/**
 * Acción del botón "Confirmar y memorizar" (limpieza en 1 clic + persistencia DataBridge)
 */
export async function confirmVisualCargoDetection() {
    if (!currentVisualAnalysis) return;

    // 1. Limpiar estado de confirmación
    currentVisualAnalysis.needsUserConfirmation = false;
    if (typeof window !== 'undefined' && window.cargoVisualAnalysis) {
        window.cargoVisualAnalysis.needsUserConfirmation = false;
    }

    // 2. Limpiar todos los resaltes ámbar suaves
    clearAllAmberHighlights();

    // 3. Actualizar semáforo a verificado verde en la tarjeta
    const badge = document.getElementById('visual-cargo-confidence-badge');
    if (badge) {
        badge.className = 'confidence-indicator sidebar-text text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-700 inline-flex items-center gap-1';
        badge.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span><span>Confirmado</span>';
    }

    const compactDot = document.getElementById('visual-cargo-compact-dot');
    if (compactDot) {
        compactDot.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0 absolute -top-0.5 -right-0.5';
    }

    // 4. Cambiar botón a "✓ Memorizado en Core"
    const confirmBtn = document.getElementById('btn-confirm-visual-cargo');
    if (confirmBtn) {
        confirmBtn.className = 'w-full px-2 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded shadow-xs flex items-center justify-center gap-1 cursor-default';
        confirmBtn.innerHTML = '<span>✓ Memorizado en Core</span>';
        confirmBtn.disabled = true;
    }

    // 5. Enviar persistencia a DataBridge (confirmCargoVisualMemory)
    try {
        const targetEndpoint = (typeof window !== 'undefined' && (
            window.DATABRIDGE_URL
            || window.DataBridge?.endpoint
            || window.SeaCharterDataBridgeAIEndpoint
        )) || '/.netlify/functions/cerebro-ia';

        const endpointUrl = targetEndpoint.endsWith('cerebro-ia')
            ? targetEndpoint
            : `${String(targetEndpoint).replace(/\/+$/, '')}/.netlify/functions/cerebro-ia`;

        const payload = {
            action: 'confirmCargoVisualMemory',
            timestamp: new Date().toISOString(),
            image_sha256: currentVisualAnalysis.imageSha256 || currentVisualAnalysis.imageHash || null,
            category: document.getElementById('cargo-type')?.value || currentVisualAnalysis.cargoCategory || currentVisualAnalysis.category,
            product: document.getElementById('cargo-product')?.value || currentVisualAnalysis.specificProduct || currentVisualAnalysis.product,
            dimensionsM: {
                length: Number(document.getElementById('project-length')?.value || currentVisualAnalysis.dimensionsM?.length || 0),
                width: Number(document.getElementById('project-width')?.value || currentVisualAnalysis.dimensionsM?.width || 0),
                height: Number(document.getElementById('project-height')?.value || currentVisualAnalysis.dimensionsM?.height || 0),
            },
            unitWeightMT: Number(document.getElementById('project-unit-weight')?.value || currentVisualAnalysis.unitWeightMT || 0),
            gearSelection: currentVisualAnalysis.gearSelection,
            swlPOL: Number(document.getElementById('gruas-swl-pol')?.value || 0),
            swlPOD: Number(document.getElementById('gruas-swl-pod')?.value || 0),
            methodPOL: document.getElementById('metodo_carga')?.value,
            methodPOD: document.getElementById('metodo_descarga_pod')?.value,
            sourceMode: currentVisualAnalysis.sourceMode,
            visualArchetype3D: currentVisualAnalysis.visualArchetype3D,
            requiresDunnage: currentVisualAnalysis.requiresDunnage,
            requiresLashing: currentVisualAnalysis.requiresLashing,
        };

        if (typeof fetch === 'function') {
            fetch(endpointUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            }).catch(() => {
                // Silently fallback if endpoint is mock or 404
            });
        }
    } catch (_) {}

    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast('✅ Detección y precedentes memorizados en Core');
    }
}

/**
 * Función central de auto-hidratación de Sección 2 desde cargoVisualAnalysis
 */
export function hydrateSection2FromCargoVisual(analysis = {}, options = {}) {
    if (!analysis || typeof analysis !== 'object') return;

    isApplyingProgrammaticChanges = true;
    try {
        const normConfidence = String(analysis.confidence || 'HIGH').toUpperCase();
        const needsConfirmation = analysis.needsUserConfirmation === true || 
            (analysis.needsUserConfirmation !== false && (normConfidence === 'MEDIUM' || normConfidence === 'LOW'));

        currentVisualAnalysis = {
            ...analysis,
            confidence: normConfidence,
            needsUserConfirmation: needsConfirmation
        };

        if (options.images && options.images.length) {
            currentVisualImages = options.images;
        }

        if (typeof window !== 'undefined') {
            window.cargoVisualAnalysis = currentVisualAnalysis;
            if (window.State) {
                window.State.cargoVisualAnalysis = currentVisualAnalysis;
                if (currentVisualImages.length) {
                    window.State.cargoImages = currentVisualImages;
                }
            }
        }

        // 1. Auto-hidratación de Categoría y Producto (compatibilidad de claves cerebro-ia + previas)
        if (typeof document !== 'undefined') {
            const catEl = document.getElementById('cargo-type');
            const prodEl = document.getElementById('cargo-product');

            const resolvedCategory = analysis.cargoCategory || analysis.category || '';
            let resolvedProduct = analysis.specificProduct || analysis.cargoName || analysis.product || analysis.commodity || '';

            const rawArchetype = String(analysis.visualArchetype3D || analysis.archetype || analysis.visual_archetype_3d || '').trim().toLowerCase();
            const isMarble = rawArchetype === 'marble'
                || rawArchetype === 'marble_blocks'
                || /m[aá]rmol|stone|piedra/i.test(resolvedProduct + ' ' + (analysis.commodity || '') + ' ' + (analysis.category || ''));

            if (isMarble) {
                if (!resolvedProduct || /^(carga general|carga homogénea|homogeneous cargo|general cargo|big bags.*|piezas especiales.*|maquinaria.*)$/i.test(resolvedProduct.trim())) {
                    resolvedProduct = 'Bloques de Mármol';
                }
            }

            if (resolvedCategory && catEl && !userManualOverrides.category) {
                catEl.value = resolvedCategory;
                if (typeof window !== 'undefined') {
                    window.updateSection2LocalState?.('cargo-type', resolvedCategory);
                    window.handleCargoCategoryChange?.();
                }
            }

            if (prodEl && !userManualOverrides.product) {
                const currentProdVal = String(prodEl.value || '').trim();
                const isGenericSelected = !currentProdVal || /^(piezas especiales.*|maquinaria.*|carga general|dry cargo|general cargo)$/i.test(currentProdVal);
                const hasExplicitUserCommit = Boolean(prodEl.dataset?.userSelected === 'true' && !isGenericSelected);

                if (!hasExplicitUserCommit && resolvedProduct) {
                    if (typeof window !== 'undefined' && typeof window.populateCargoProducts === 'function') {
                        window.populateCargoProducts(resolvedProduct);
                    }
                    const options = Array.from(prodEl.options || []);
                    const matchedOption = options.find((opt) =>
                        opt.value.toLowerCase() === resolvedProduct.toLowerCase() ||
                        (isMarble && /m[aá]rmol/i.test(opt.value)) ||
                        opt.textContent.toLowerCase() === resolvedProduct.toLowerCase()
                    );

                    if (matchedOption) {
                        prodEl.value = matchedOption.value;
                    } else if (resolvedProduct) {
                        prodEl.value = resolvedProduct;
                    }

                    if (typeof window !== 'undefined') {
                        window.updateSection2LocalState?.('cargo-product', prodEl.value);
                        window.applySelectedCargoProduct?.(true);
                    }
                }
            }

            // Dimensiones en ProjectCargoEngine (length, width, height)
            const dims = analysis.dimensionsM || analysis.dimensions || null;
            if (dims) {
                const lenVal = Number(dims.length ?? dims.lengthM ?? dims.largo ?? 0);
                const widVal = Number(dims.width ?? dims.widthM ?? dims.ancho ?? 0);
                const hgtVal = Number(dims.height ?? dims.heightM ?? dims.alto ?? 0);

                if (lenVal > 0 && !userManualOverrides.length) {
                    const lenInput = document.getElementById('project-length');
                    if (lenInput) lenInput.value = String(lenVal);
                    if (window.State) { window.State.largo = lenVal; window.State.length = lenVal; }
                }
                if (widVal > 0 && !userManualOverrides.width) {
                    const widInput = document.getElementById('project-width');
                    if (widInput) widInput.value = String(widVal);
                    if (window.State) { window.State.ancho = widVal; window.State.width = widVal; }
                }
                if (hgtVal > 0 && !userManualOverrides.height) {
                    const hgtInput = document.getElementById('project-height');
                    if (hgtInput) hgtInput.value = String(hgtVal);
                    if (window.State) { window.State.alto = hgtVal; window.State.height = hgtVal; }
                }
            }

            // Sincronizar pills de método de ambos puertos
            if (typeof window !== 'undefined') {
                window.renderMethodPills?.('pol');
                window.renderMethodPills?.('pod');
            }

            // Peso unitario para cálculo de SWL
            const unitWeightInput = document.getElementById('project-unit-weight');
            const unitWeightVal = Number(analysis.unitWeightMT ?? analysis.unitWeight ?? unitWeightInput?.value ?? 0);
            if (analysis.unitWeightMT !== undefined && unitWeightInput && !userManualOverrides.unit_weight) {
                unitWeightInput.value = String(analysis.unitWeightMT);
                if (typeof window !== 'undefined' && window.State) {
                    window.State.unitWeightMT = analysis.unitWeightMT;
                    window.State.pesoUnitario = analysis.unitWeightMT;
                }
            }

            // 2. Auto-selección de grúa (gearSelection) en POL y POD
            const rawGear = String(analysis.gearSelection || analysis.gear_selection || '').trim();
            const rawWarning = String(analysis.craneSwlWarning || analysis.warning || analysis.gearWarning || '').trim();
            const isVesselGearless = Boolean(
                typeof window !== 'undefined' && window.State && (window.State.has_gears === false || window.State.is_gearless === true || window.State.gearless === true)
            );

            const isShoreCraneMandatory = Boolean(
                isVesselGearless ||
                rawGear.toUpperCase() === 'SHORE_CRANE' ||
                rawGear.toUpperCase().includes('SHORE') ||
                rawGear.toLowerCase().includes('portuaria') ||
                rawGear.toLowerCase().includes('gearless') ||
                /gr[uú]a portuaria|shore[ -]?crane|gearless|swl insuficiente|insuficiente/i.test(rawWarning)
            );

            let effectiveGear = rawGear;
            if (isShoreCraneMandatory) {
                effectiveGear = 'Grúa Portuaria';
            }

            if (effectiveGear) {
                ['pol', 'pod'].forEach(side => {
                    const overrideKey = `method_${side}`;
                    if (userManualOverrides[overrideKey]) return; // Respetar cambios manuales del usuario

                    const allowedLabels = getAllowedMethodLabels(side);
                    let matchedLabel = resolveGearMethodLabel(effectiveGear, allowedLabels);

                    // Si se requiere grúa portuaria obligatoria, forzar opción portuaria y asegurar que no quede grúa barco
                    if (isShoreCraneMandatory) {
                        if (!matchedLabel || matchedLabel.includes('Barco') || !matchedLabel.includes('Portuaria')) {
                            const portOption = allowedLabels.find(l => l.includes('Grúa Portuaria')) ||
                                               allowedLabels.find(l => l.includes('Portuaria'));
                            if (portOption) {
                                matchedLabel = portOption;
                            } else if (matchedLabel && matchedLabel.includes('Grúa Barco')) {
                                matchedLabel = matchedLabel.replace('Grúa Barco', 'Grúa Portuaria');
                            } else {
                                matchedLabel = 'Hierro/Acero - Grúa Portuaria';
                            }
                        }
                    }

                    if (matchedLabel) {
                        const selectId = side === 'pod' ? 'metodo_descarga_pod' : 'metodo_carga';
                        const selectEl = document.getElementById(selectId);
                        const methodValue = getMethodValueForLabel(matchedLabel);

                        if (selectEl) {
                            if (methodValue && selectEl.options && Array.isArray(selectEl.options) && !selectEl.options.some(o => o.value === methodValue)) {
                                if (typeof document.createElement === 'function' && typeof selectEl.appendChild === 'function') {
                                    const opt = document.createElement('option');
                                    opt.value = methodValue;
                                    opt.textContent = matchedLabel;
                                    selectEl.appendChild(opt);
                                }
                            }
                            selectEl.value = methodValue;
                            if (typeof selectEl.dispatchEvent === 'function') {
                                try { selectEl.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
                            }
                        }

                        // Invocar selectMethodPill oficial
                        if (typeof window !== 'undefined' && typeof window.selectMethodPill === 'function') {
                            window.selectMethodPill(side, matchedLabel);
                        }

                        // Actualizar visualmente los botones de píldoras en el DOM asegurando que Grúa Barco quede inactiva
                        const containerId = side === 'pod' ? 'pills_metodo_descarga' : 'pills_metodo_carga';
                        const container = document.getElementById(containerId);
                        if (container && typeof container.querySelectorAll === 'function') {
                            const buttons = Array.from(container.querySelectorAll('button[data-method-label]'));
                            buttons.forEach(btn => {
                                const btnLabel = btn.getAttribute('data-method-label') || '';
                                const isTarget = btnLabel === matchedLabel;
                                const isShip = btnLabel.includes('Barco');
                                if (isTarget) {
                                    btn.setAttribute('data-active', 'true');
                                    btn.setAttribute('aria-pressed', 'true');
                                    btn.classList?.add?.('method-pill-active');
                                    btn.classList?.remove?.('bg-slate-100', 'text-slate-700');
                                } else if (isShip || isShoreCraneMandatory) {
                                    if (btnLabel !== matchedLabel) {
                                        btn.setAttribute('data-active', 'false');
                                        btn.setAttribute('aria-pressed', 'false');
                                        btn.classList?.remove?.('method-pill-active');
                                    }
                                }
                            });
                        }

                        // Disparar actualización de estado y recálculo de ritmo tras cambiar el método
                        if (typeof window !== 'undefined') {
                            window.updateSection2LocalState?.(selectId, methodValue);
                            window.updateCargoOperationDraft?.(selectId, methodValue);
                            window.handlePortMethodChange?.(side);
                            window.renderMethodPills?.(side);
                            window.actualizarSubmoduloGruas?.(side);
                            window.calcularRitmoGrua?.(side);
                        }
                    }
                });
            }

            // 3. Verificación de SWL y craneSwlWarning (respetando userManualOverrides.swl_pol / swl_pod)
            const recSwl = Number(analysis.recommendedMinCraneSwlMT || (isShoreCraneMandatory ? 30 : 0));
            ['pol', 'pod'].forEach(side => {
                const swlOverrideKey = `swl_${side}`;
                const swlInput = document.getElementById(`gruas-swl-${side}`);
                const taraInput = document.getElementById(`gruas-tara-${side}`);
                if (!swlInput) return;

                const currentSwl = parseFloat(swlInput.value) || 0;
                const tara = taraInput ? (parseFloat(taraInput.value) || 0) : 0;
                const minRequired = unitWeightVal + tara;

                // Actualizar si está por debajo del mínimo recomendado (recSwl) o por debajo de minRequired
                if (recSwl > 0 || minRequired > 0) {
                    const targetSwl = Math.max(recSwl, minRequired);
                    if (currentSwl < targetSwl) {
                        if (!userManualOverrides[swlOverrideKey]) {
                            swlInput.value = String(targetSwl);
                            if (typeof window !== 'undefined') {
                                window.updateCargoOperationDraft?.(swlInput.id, swlInput.value);
                                window.calcularRitmoGrua?.(side);
                            }
                        }

                        // Mostrar aviso ámbar discreto debajo de SWL Grúa
                        updateCraneSwlWarning(side, true, {
                            customWarningText: analysis.craneSwlWarning,
                            recommendedSwl: recSwl || targetSwl,
                            minRequired
                        });
                    } else if (analysis.craneSwlWarning) {
                        updateCraneSwlWarning(side, true, { customWarningText: analysis.craneSwlWarning });
                    } else {
                        updateCraneSwlWarning(side, false);
                    }
                } else if (analysis.craneSwlWarning) {
                    updateCraneSwlWarning(side, true, { customWarningText: analysis.craneSwlWarning });
                }

                // Asegurar recálculo de ritmo de grúa con el método y SWL efectivos
                if (typeof window !== 'undefined' && typeof window.calcularRitmoGrua === 'function') {
                    window.calcularRitmoGrua(side);
                }
            });

            // Disparar cascada de días de puerto y recálculo general si está disponible
            if (typeof window !== 'undefined') {
                if (typeof window.recalcularDiasPuerto === 'function') {
                    window.recalcularDiasPuerto();
                }
                if (typeof window.syncCalculatorAndMatching === 'function') {
                    window.syncCalculatorAndMatching('calculator');
                }
            }

            // 4. Semáforo de confianza y resalte ámbar suave
            if (needsConfirmation) {
                highlightUnconfirmedFields();
            } else {
                clearAllAmberHighlights();
            }
        }

        // 5. Actualizar la tarjeta en el sidebar
        updateCargoVisualSidebarCard(currentVisualAnalysis, options);

        // 6. Sincronizar con Estiba & Cargo Plan H18
        syncH18FromAutoFill(options.h18AutoFill || analysis.h18AutoFill || {}, analysis);

    } finally {
        isApplyingProgrammaticChanges = false;
    }
}

/**
 * Sincroniza datos de h18AutoFill con el módulo H18
 */
export function syncH18FromAutoFill(h18Data = {}, analysis = {}) {
    if (typeof document === 'undefined') return;

    const manager = typeof window !== 'undefined' ? window.stowageH18Manager : null;
    const rawArchetype = String(
        h18Data.visualArchetype3D
        || analysis.visualArchetype3D
        || analysis.archetype
        || analysis.visual_archetype_3d
        || ''
    ).trim().toLowerCase();

    let cargoName = (
        h18Data.cargoName
        || h18Data.specificProduct
        || analysis.specificProduct
        || analysis.cargoName
        || analysis.product
        || analysis.commodity
        || ''
    ).trim();

    const isMarble = rawArchetype === 'marble'
        || rawArchetype === 'marble_blocks'
        || /m[aá]rmol|stone|piedra/i.test(cargoName + ' ' + (analysis.category || ''));

    if (isMarble && (!cargoName || /^(carga general|carga homogénea|homogeneous cargo|general cargo|big bags.*)$/i.test(cargoName))) {
        cargoName = 'Bloques de Mármol';
    } else if (!cargoName) {
        cargoName = isMarble ? 'Bloques de Mármol' : 'Carga General';
    }

    const dims = h18Data.dimensionsM || analysis.dimensionsM || analysis.dimensions || {};
    const length = Number(h18Data.length ?? dims.length ?? (isMarble ? 3.0 : 1.0));
    const width = Number(h18Data.width ?? dims.width ?? (isMarble ? 2.0 : 1.0));
    const height = Number(h18Data.height ?? dims.height ?? (isMarble ? 1.8 : 1.3));
    const unitWeight = Number(h18Data.unitWeight ?? h18Data.unitWeightMT ?? analysis.unitWeightMT ?? (isMarble ? 25.0 : 1.5));
    const tiers = Number(h18Data.tiers ?? analysis.tiers ?? (isMarble ? 2 : 4));
    const brokenPct = Number(h18Data.brokenStowagePct ?? (isMarble ? 15 : 5));
    const targetMT = Number(h18Data.targetCargoMT ?? document.getElementById('cargo-qty')?.value ?? 0);

    const sourceMode = h18Data.sourceMode || analysis.sourceMode || '';
    const items = h18Data.items || h18Data.packingList || null;

    if (sourceMode === 'PACKING_LIST_VERIFIED' && Array.isArray(items) && items.length > 0) {
        if (manager) {
            manager.packingList = items;
            manager.switchSubTab('project_cargo');
            manager.calculateProjectCargoStowage({ syncTelemetry: false });
        }
    } else {
        const el = (id) => document.getElementById(id);
        if (el('h18-input-name')) el('h18-input-name').value = cargoName;
        if (el('h18-input-length')) el('h18-input-length').value = length;
        if (el('h18-input-width')) el('h18-input-width').value = width;
        if (el('h18-input-height')) el('h18-input-height').value = height;
        if (el('h18-input-weight')) el('h18-input-weight').value = unitWeight;
        if (el('h18-input-tiers')) el('h18-input-tiers').value = tiers;
        if (el('h18-input-broken')) el('h18-input-broken').value = brokenPct;
        if (targetMT > 0 && el('h18-input-target')) el('h18-input-target').value = targetMT;

        // Seleccionar automáticamente la opción de plantilla rápida
        const templateSelect = el('h18-template-select');
        if (templateSelect) {
            if (isMarble) {
                templateSelect.value = 'marmol';
            } else if (length !== 1.0 || width !== 1.0 || height !== 1.3 || unitWeight !== 1.5) {
                templateSelect.value = 'personalizado';
            }
        }

        if (manager) {
            manager.visualArchetype3D = isMarble ? 'marble' : (analysis.visualArchetype3D || 'big_bags');
            if (analysis.requiresDunnage !== undefined) manager.requiresDunnage = analysis.requiresDunnage;
            if (analysis.requiresLashing !== undefined) manager.requiresLashing = analysis.requiresLashing;
            manager.switchSubTab('homogeneous');
            // Refrescar de inmediato los cálculos y el plano/resumen de H18
            manager.calculateStowage();
        }
    }
}

/**
 * Escucha interacciones directas del usuario para registrar cambios manuales
 * y remover el resalte ámbar del campo que el usuario valide/modifique.
 */
export function setupUserOverrideListeners() {
    if (typeof document === 'undefined') return;

    // Categoría
    const catEl = document.getElementById('cargo-type');
    if (catEl) {
        catEl.addEventListener('change', (e) => {
            if (isApplyingProgrammaticChanges || e.isProgrammatic) return;
            userManualOverrides.category = true;
            setFieldAmberHighlight('cargo-type', false);
        });
    }

    // Producto
    const prodEl = document.getElementById('cargo-product');
    if (prodEl) {
        prodEl.addEventListener('change', (e) => {
            if (isApplyingProgrammaticChanges || e.isProgrammatic) return;
            userManualOverrides.product = true;
            setFieldAmberHighlight('cargo-product', false);
        });
    }

    // Dimensiones en ProjectCargoEngine
    const lenEl = document.getElementById('project-length');
    if (lenEl) {
        lenEl.addEventListener('input', (e) => {
            if (isApplyingProgrammaticChanges) return;
            userManualOverrides.length = true;
        });
    }
    const widEl = document.getElementById('project-width');
    if (widEl) {
        widEl.addEventListener('input', (e) => {
            if (isApplyingProgrammaticChanges) return;
            userManualOverrides.width = true;
        });
    }
    const hgtEl = document.getElementById('project-height');
    if (hgtEl) {
        hgtEl.addEventListener('input', (e) => {
            if (isApplyingProgrammaticChanges) return;
            userManualOverrides.height = true;
        });
    }

    // Métodos POL y POD
    ['pol', 'pod'].forEach(side => {
        const containerId = side === 'pod' ? 'pills_metodo_descarga' : 'pills_metodo_carga';
        const container = document.getElementById(containerId);
        if (container) {
            container.addEventListener('click', (e) => {
                if (isApplyingProgrammaticChanges) return;
                const pillBtn = e.target.closest('button[data-method-label]');
                if (pillBtn) {
                    userManualOverrides[`method_${side}`] = true;
                    setFieldAmberHighlight(containerId, false);
                }
            });
        }

        const swlEl = document.getElementById(`gruas-swl-${side}`);
        if (swlEl) {
            swlEl.addEventListener('input', (e) => {
                if (isApplyingProgrammaticChanges) return;
                userManualOverrides[`swl_${side}`] = true;
            });
        }
    });

    const unitWeightEl = document.getElementById('project-unit-weight');
    if (unitWeightEl) {
        unitWeightEl.addEventListener('input', (e) => {
            if (isApplyingProgrammaticChanges) return;
            userManualOverrides.unit_weight = true;
        });
    }
}

/**
 * Inicializador del módulo
 */
export function initCargoVisualModule() {
    if (typeof window === 'undefined') return;

    // Conectar funciones globales
    window.applyCargoVisualAnalysis = (analysis, opts) => hydrateSection2FromCargoVisual(analysis, opts);
    window.hydrateSection2FromCargoVisual = hydrateSection2FromCargoVisual;
    window.confirmVisualCargoDetection = confirmVisualCargoDetection;
    window.updateCargoVisualSidebarCard = updateCargoVisualSidebarCard;
    window.openCargoVisualLightbox = openCargoVisualLightbox;
    window.closeCargoVisualLightbox = closeCargoVisualLightbox;
    window.syncH18FromAutoFill = syncH18FromAutoFill;
    window.userManualOverrides = userManualOverrides;

    // Escuchar evento personalizado
    window.addEventListener('cargo-visual-analysis', (e) => {
        hydrateSection2FromCargoVisual(e.detail?.analysis || e.detail, e.detail?.options || {});
    });

    // Configurar listeners de override manual
    setupUserOverrideListeners();

    // Sincronizar estado inicial si window.cargoVisualAnalysis ya está definido
    if (window.cargoVisualAnalysis) {
        hydrateSection2FromCargoVisual(window.cargoVisualAnalysis);
    }
}

// Auto-inicialización en entorno de navegador
if (typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCargoVisualModule);
    } else {
        initCargoVisualModule();
    }
}
