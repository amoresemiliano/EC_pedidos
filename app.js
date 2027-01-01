// CONFIGURACIÓN API
// Cambiar a la URL de tu servidor en producción (ej. 'https://tudominio.com/backend/')
const API_URL = 'backend/';
let sessionUser = null;
let csrfToken = '';
const active = record => record && String(record.is_active) !== '0';
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matchesSearch = (value, query) => fold(query).trim().split(/\s+/).every(word => fold(value).includes(word));
const selectScore = query => data => matchesSearch(data.text, query) ? 1 : 0;
const selectedValue = (select, control) => control ? String(control.getValue() || '') : String(select.value || '');

const hasStatus = record => record?.is_active !== null && record?.is_active !== undefined;
const providerIds = product => {
    const ids = Array.isArray(product.provider_ids_array) && product.provider_ids_array.length
        ? product.provider_ids_array : String(product.provider_ids || product.provider_id || '').split(',');
    return ids.map(id => String(id).trim()).filter(Boolean);
};
const eligible = (product, providerId) => active(product) && providerIds(product).includes(String(providerId));
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validQty = value => Number.isFinite(Number(value)) && Number(value) >= 0.01 && Number(value) <= 99999999.99 && Math.abs(Number(value) - Math.round(Number(value) * 100)/100) < 0.000001;
const today = () => new Date().toLocaleDateString('sv-SE', {timeZone:'Europe/Madrid'});

// FUNCIONES DE PETICIÓN (AJAX con Fetch API)
const api = {
    async get(endpoint) {
        try {
            const res = await fetch(API_URL + endpoint);
            if(res.status===401 && sessionUser){
                sessionUser=null;csrfToken='';
                document.querySelectorAll('.modal').forEach(m=>m.style.display='none');
                auth.showLogin('Tu sesión ya no es válida. Inicia sesión nuevamente.');
            }
            return await res.json();
        } catch (e) {
            console.error('Error GET:', e);
            return null;
        }
    },
    async post(endpoint, data) {
        try {
            const res = await fetch(API_URL + endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
                body: JSON.stringify(data)
            });
            if(res.status===401 && sessionUser){
                sessionUser=null;csrfToken='';
                document.querySelectorAll('.modal').forEach(m=>m.style.display='none');
                auth.showLogin('Tu sesión ya no es válida. Inicia sesión nuevamente.');
            }
            return await res.json();
        } catch (e) {
            console.error('Error POST:', e);
            return null;
        }
    },
    async put(endpoint, data) {
        try {
            const res = await fetch(API_URL + endpoint, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
                body: JSON.stringify(data)
            });
            if(res.status===401 && sessionUser){
                sessionUser=null;csrfToken='';
                document.querySelectorAll('.modal').forEach(m=>m.style.display='none');
                auth.showLogin('Tu sesión ya no es válida. Inicia sesión nuevamente.');
            }
            return await res.json();
        } catch (e) {
            console.error('Error PUT:', e);
            return null;
        }
    },
    async delete(endpoint, id) {
        try {
            const res = await fetch(API_URL + endpoint, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
                body: JSON.stringify({ id })
            });
            if(res.status===401 && sessionUser){
                sessionUser=null;csrfToken='';
                document.querySelectorAll('.modal').forEach(m=>m.style.display='none');
                auth.showLogin('Tu sesión ya no es válida. Inicia sesión nuevamente.');
            }
            return await res.json();
        } catch (e) {
            console.error('Error DELETE:', e);
            return null;
        }
    }
};

// ESTADO GLOBAL CACHEADO (para no consultar DB constantemente al crear órdenes)
let cache = {
    products: [],
    providers: [],
    lists: {}
};

async function loadCache() {
    const [products, providers, lists] = await Promise.all([api.get('products.php'), api.get('providers.php'), api.get('lists.php')]);
    if (!Array.isArray(products) || !Array.isArray(providers) || !lists || lists.error) throw new Error('No se pudo cargar el catálogo. Vuelve a iniciar sesión.');
    cache = {products, providers, lists};
    
    // Sort products and providers alphabetically
    cache.products.sort((a, b) => a.name.localeCompare(b.name));
    cache.providers.sort((a, b) => a.name.localeCompare(b.name));
}

// AUTENTICACIÓN Y ROLES (Real con PHP Backend)
const auth = {
    async login() {
        const err = document.getElementById('login-error');
        err.innerText = 'Cargando...';
        const res = await api.post('login.php', {
            username: document.getElementById('login-user').value,
            password: document.getElementById('login-pass').value
        });
        if (res?.success) {
            document.getElementById('login-pass').value = '';
            await this.showApp(res);
        } else err.innerText = res?.message || 'Error al conectar con el servidor.';
    },
    async logout() {
        const res = await api.post('login.php', {action:'logout'});
        if (!res?.success) return alert(res?.error || 'No se pudo cerrar sesión. Intenta nuevamente.');
        sessionUser = null; csrfToken = '';
        currentOrder = []; editingOrderId = null; editingOrderRef = null;
        cache = {products:[], providers:[], lists:{}};
        document.querySelectorAll('.modal').forEach(m => m.style.display = 'none');
        this.showLogin();
    },
    showLogin(message = '') {
        document.getElementById('login-screen').style.display = 'flex';
        document.getElementById('app-container').style.display = 'none';
        document.getElementById('login-error').innerText = message;
    },
    async checkAuth() {
        localStorage.removeItem('loggedUser'); // legacy browser-only identity is no longer trusted
        const res = await api.get('login.php');
        if (res?.success) await this.showApp(res);
        else this.showLogin();
    },
    async showApp(res) {
        sessionUser = res.user; csrfToken = res.csrf;
        try { await loadCache(); }
        catch (error) { this.showLogin(error.message); return; }
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('app-container').style.display = 'block';
        document.getElementById('current-user-display').innerText = sessionUser.name;
        document.getElementById('tab-btn-config').style.display = sessionUser.role === 'admin' ? 'flex' : 'none';
        orderManager.reset();
        ui.loadProviders();
        ui.openTab('pedidos');
    },
    getCurrentUser() { return sessionUser || {}; }
};

// UTILIDADES PARA CRUD
const generateId = () => Date.now().toString();

// ESTADO DE LA APLICACIÓN
let currentOrder = [];
let editingOrderId = null;
let editingOrderRef = null;
let busySaving = false;

// MÓDULO DE LÓGICA DE ÓRDENES
const orderManager = {
    selectedProvider() {
        const id = selectedValue(document.getElementById('provider-select'), ui._tomProvider);
        return cache.providers.find(p => String(p.id) === String(id) && active(p));
    },
    addItem() {
        const pId = selectedValue(document.getElementById('product-select'), ui._tomProduct);
        const qty = document.getElementById('quantity').value;
        const provider = this.selectedProvider();
        const product = cache.products.find(p => String(p.id) === String(pId));
        if (!provider || !product || !eligible(product, provider.id) || !validQty(qty)) {
            return alert('Selecciona un producto asociado y una cantidad válida (hasta dos decimales).');
        }
        currentOrder.push({...product, unit_price:orderPricing.catalogPrice(product.price), qty:Number(qty)});
        this.render();
        document.getElementById('quantity').value = '';
    },
    updateQty(index, newQty) {
        if (validQty(newQty)) { currentOrder[index].qty = Number(newQty); this.render(); }
        else { alert('Introduce una cantidad positiva con hasta dos decimales.'); this.render(); }
    },
    removeItem(index) { currentOrder.splice(index, 1); this.render(); },
    render() {
        currentOrder.forEach(item => {
            if (editingOrderId && item.line_id != null) return;
            const product=cache.products.find(p=>String(p.id)===String(item.id));
            if(product)item.unit_price=orderPricing.catalogPrice(product.price);
        });
        const list = document.getElementById('order-list');
        list.innerHTML = currentOrder.length ? currentOrder.map((item, idx) => `
            <li class="order-item">
                <span>${escapeHtml(item.name)}<small>${escapeHtml(item.unit)} · ${item.unit_price == null ? 'Sin precio' : orderPricing.format(orderPricing.hundredths(item.unit_price)) + ' / unidad'}</small>
                <small class="line-price">${item.unit_price == null ? 'Subtotal pendiente' : 'Subtotal: ' + orderPricing.format(orderPricing.subtotal(item))}</small></span>
                <input type="number" aria-label="Cantidad" min="0.01" step="0.01" class="qty-edit" value="${Number(item.qty)}" onchange="orderManager.updateQty(${idx},this.value)">
                <button class="btn-remove" title="Quitar producto" onclick="orderManager.removeItem(${idx})">✕</button>
            </li>`).join('') : '<li class="empty-state">Todavía no has añadido productos.</li>';
        const totals = orderPricing.total(currentOrder);
        const summary = document.getElementById('order-total');
        summary.hidden = !currentOrder.length;
        document.getElementById('order-total-label').textContent = totals.missing && totals.known ? 'Subtotal conocido' : 'Total estimado';
        document.getElementById('order-total-value').textContent = totals.known ? orderPricing.format(totals.cents) : 'No disponible';
        document.getElementById('order-total-note').textContent = totals.missing ? totals.missing + ' producto(s) sin precio registrado.' : 'Según precios registrados en el catálogo.';
        const empty = !currentOrder.length || busySaving;
        ['send-whatsapp','btn-save-order','btn-download-pdf','btn-save-pdf','btn-update-order'].forEach(id => document.getElementById(id).disabled = empty);
    },
    draft() {
        const provider = this.selectedProvider();
        if (!provider || !currentOrder.length) { alert('Selecciona un proveedor y añade productos.'); return null; }
        const items = [];
        for (const item of currentOrder) {
            const product = cache.products.find(p => String(p.id) === String(item.id) && eligible(p, provider.id));
            if (!product || !validQty(item.qty)) { alert('La orden contiene productos o cantidades que ya no son válidos. Revísala.'); return null; }
            items.push({id:product.id, name:product.name, unit:product.unit, qty:Number(item.qty),
                unit_price:editingOrderId && item.line_id != null ? item.unit_price : orderPricing.catalogPrice(product.price),
                ...(editingOrderId && item.line_id != null ? {line_id:item.line_id} : {})});
        }
        return {provider_id:provider.id, provider:provider.name, phone:provider.phone, ref:null, date:today(), items};
    },
    downloadPdf() {
        const draft = this.draft();
        if (draft) orderPdf.download(draft); // preview, not a database write
    },
    async saveOrder(whatsapp = false, pdf = false) {
        if (busySaving) return;
        const draft = this.draft();
        if (!draft) return;
        const phone = String(draft.phone || '').replace(/[\s()+-]/g, '');
        if (whatsapp && !/^\d{7,15}$/.test(phone)) return alert('El proveedor no tiene un móvil válido con prefijo internacional.');
        // Create the window on the click to avoid popup blocking during the request.
        const popup = whatsapp ? window.open('about:blank','_blank') : null;
        if (whatsapp && !popup) return alert('Permite las ventanas emergentes para abrir WhatsApp.');
        if (popup) popup.opener = null;
        busySaving = true; this.render();
        try {
            const res = await api.post('orders.php', {provider_id:draft.provider_id, items:draft.items});
            if (!res?.success) {
                if (popup) popup.close();
                return alert(res?.error || 'No se ha podido guardar la orden. No se abrió WhatsApp.');
            }
            if (popup) {
                const msg = 'Buenos días, le envío la orden de compra de Taquería Maravillas (' + res.ref + '). ¡Muchas gracias!\n\n' +
                    draft.items.map(i => '• ' + i.name + ': ' + i.qty + ' ' + i.unit).join('\n') +
                    '\n\nQuedo a la espera de confirmación. Saludos cordiales.';
                popup.location.href = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(msg);
            }
            if (pdf) orderPdf.download({...draft, items:res.items || draft.items, ref:res.ref, date:res.date || draft.date});
            this.reset();
            alert('Orden ' + res.ref + ' guardada. Puedes descargar su PDF en el historial.');
            ui.openTab('historial');
        } finally { busySaving = false; this.render(); }
    },
    sendOrder() { return this.saveOrder(true); },
    async updateOrder() {
        if (!editingOrderId || busySaving) return;
        const draft = this.draft();
        if (!draft) return;
        busySaving = true; this.render();
        try {
            const res = await api.put('orders.php', {id:editingOrderId, provider_id:draft.provider_id, items:draft.items});
            if (!res?.success) return alert(res?.error || 'No se pudo actualizar la orden.');
            alert('Orden actualizada.');
            this.reset();
            ui.openTab('historial');
        } finally { busySaving = false; this.render(); }
    },
    setEditMode(isEditing) {
        document.getElementById('send-whatsapp').style.display = isEditing ? 'none' : 'flex';
        document.getElementById('btn-save-order').style.display = isEditing ? 'none' : 'flex';
        document.getElementById('btn-save-pdf').style.display = isEditing ? 'none' : 'flex';
        document.getElementById('btn-update-order').style.display = isEditing ? 'flex' : 'none';
        document.getElementById('btn-cancel-edit').style.display = isEditing ? 'flex' : 'none';
        document.querySelector('#pedidos h1').innerText = isEditing ? 'Editar orden ' + editingOrderRef : 'Nueva orden de compra';
    },
    reset() {
        editingOrderId = null; editingOrderRef = null; currentOrder = [];
        this.setEditMode(false);
        if (ui._tomProvider) ui._tomProvider.clear(true);
        else document.getElementById('provider-select').value = '';
        ui._selectedProvider = '';
        ui.handleProviderChange();
        this.render();
    },
    cancelEdit() { this.reset(); }
};

// MÓDULO DE INTERFAZ DE USUARIO (UI)
const ui = {
    openTab(tabId) {
        document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(tabId).classList.add('active');
        
        const btn = document.querySelector(`.tab-btn[onclick="ui.openTab('${tabId}')"]`);
        if (btn) btn.classList.add('active');
        
        if (tabId === 'historial') this.renderHistory();
    },

    loadProductsSelect(providerId = selectedValue(document.getElementById('provider-select'), this._tomProvider)) {
        const pSelect = document.getElementById('product-select');
        const provider = cache.providers.find(p => String(p.id) === String(providerId) && active(p));
        const filtered = provider ? cache.products.filter(product => eligible(product, providerId)) : [];
        if (!this._tomProduct) {
            pSelect.disabled = false;
            this._tomProduct = new TomSelect(pSelect, {create:false,maxItems:1,sortField:{field:'text',direction:'asc'},
                score:selectScore, plugins:['clear_button'], placeholder:'Selecciona un proveedor primero'});
        }
        const control = this._tomProduct;
        control.enable();
        control.clear(true);
        control.clearOptions();
        control.addOptions(filtered.map(product => ({value:String(product.id),text:product.name})));
        control.settings.placeholder = filtered.length ? 'Buscar producto...' : provider ? 'Sin productos activos asociados' : 'Selecciona un proveedor primero';
        if (control.control_input) control.control_input.placeholder=control.settings.placeholder;
        control.inputState?.();
        control.refreshOptions(false);
        if (!filtered.length) control.disable();
        document.getElementById('product-count').textContent = provider ? filtered.length + ' producto(s) disponible(s)' : '';
        document.getElementById('add-product-btn').disabled = !filtered.length;
    },
    loadProviders() {
        const sel = document.getElementById('provider-select');
        const previous = selectedValue(sel, this._tomProvider);
        if (!this._tomProvider) {
            this._tomProvider = new TomSelect(sel, {create:false,maxItems:1,sortField:{field:'text',direction:'asc'},
                score:selectScore, plugins:['clear_button'],placeholder:'Buscar proveedor...',
                onChange:value => this.handleProviderChange(value)});
        }
        const control = this._tomProvider;
        control.clear(true);
        control.clearOptions();
        const options = cache.providers.filter(active).map(p => ({value:String(p.id),text:p.name}));
        control.addOptions(options);
        if (options.some(p=>p.value===previous)) control.setValue(previous,true);
        control.refreshOptions(false);
        const current = selectedValue(sel, control);
        if (!current && currentOrder.length) {
            currentOrder = []; editingOrderId = null; editingOrderRef = null;
            orderManager.setEditMode(false); orderManager.render();
        }
        this._selectedProvider = current;
        this.handleProviderChange(current);
    },
    handleProviderChange(value) {
        const sel = document.getElementById('provider-select');
        const chosen = value === undefined ? selectedValue(sel, this._tomProvider) : String(value || '');
        const previous = this._selectedProvider || '';
        if (previous !== chosen && currentOrder.length) {
            if (busySaving || !confirm('Al cambiar de proveedor se vaciará la orden. ¿Continuar?')) {
                if (this._tomProvider) this._tomProvider.setValue(previous, true);
                else sel.value = previous;
                return;
            }
            currentOrder = []; orderManager.render();
        }
        this._selectedProvider = chosen;
        const provider = cache.providers.find(p => String(p.id) === chosen && active(p));
        document.getElementById('new-provider-fields').style.display = 'none';
        document.getElementById('provider-name').value = provider?.name || '';
        document.getElementById('provider-phone').value = provider?.phone || '';
        this.loadProductsSelect(provider?.id || '');
    },
    clearTom(type) {
        const control = type === 'providers' ? this._tomProvider : this._tomProduct;
        if (!control || control.isDisabled) return;
        control.clear();
        control.setTextboxValue('');
        control.refreshOptions(false);
        control.focus();
    },
    clearSearch(id, callback) {
        const field = document.getElementById(id);
        field.value = '';
        if (callback) callback();
        field.focus();
    },
    filterCatalog(type, records) {
        const prefix=({products:'admin-prod',providers:'admin-prov',users:'admin-user',lists:'admin-pay'})[type];
        const query=document.getElementById(prefix+'-search')?.value || '';
        const status=document.getElementById(prefix+'-status')?.value || 'all';
        return records.filter(r=>{
            if(status==='active' && !active(r)) return false;
            if(status==='inactive' && active(r)) return false;
            return matchesSearch([r.name,r.provider_name,r.family,r.city,r.phone,r.username,r.role].filter(Boolean).join(' '),query);
        });
    },
    statusAction(type, record) {
        const available=hasStatus(record);
        const enabled=active(record);
        const self=type==='users' && Number(record.id)===Number(auth.getCurrentUser().id);
        const label=!available?'Activación pendiente de MySQL':self?'No puedes desactivar tu propia cuenta':enabled?'Desactivar':'Activar';
        const css=available?(enabled?'icon-active':'icon-inactive'):'icon-pending';
        return `<button class="btn-icon ${css}" title="${label}" aria-label="${label} ${escapeHtml(record.name)}" ${self?'disabled':''}
            onclick="ui.setCatalogActive('${type}', ${Number(record.id)}, this)"><i class="fas ${enabled?'fa-toggle-on':'fa-toggle-off'}" aria-hidden="true"></i></button>`;
    },
    async setCatalogActive(type, id, button) {
        if (auth.getCurrentUser().role !== 'admin') return;
        const listType=document.getElementById('admin-list-type').value;
        const records=type==='users'?window._currentUsers:type==='lists'?cache.lists[listType]:cache[type];
        const record=records?.find(p=>Number(p.id)===id);
        if (!record) return;
        if (!hasStatus(record)) return alert('Aún falta habilitar este estado en la base de datos de pruebas (migración SQL).');
        const desired=!active(record);
        if(type==='users' && !desired && !confirm('¿Desactivar el acceso de '+record.name+'?')) return;
        button.disabled=true;
        const res=await api.put(type+'.php',{id,is_active:desired?1:0});
        if(!res?.success){button.disabled=false;return alert(res?.error||'No se pudo guardar el estado.');}
        record.is_active=desired?1:0;
        if(type==='providers'){await this.renderAdminProviders();this.loadProviders();}
        else if(type==='products'){
            if(!desired) currentOrder=currentOrder.filter(i=>Number(i.id)!==id);
            await this.renderAdminProducts();this.loadProductsSelect();orderManager.render();
        } else if(type==='users') await this.renderAdminUsers();
        else await this.renderAdminPayments();
    },

    async renderHistory() {
        const body = document.getElementById('history-body');
        body.innerHTML = '<tr><td colspan="6">Cargando...</td></tr>';
        
        const user = auth.getCurrentUser();
        const result = await api.get('orders.php');
        const history = Array.isArray(result) ? result : [];
        
        window._currentHistory = history; 
        
        const filterUser = document.getElementById('filter-user');
        if (filterUser) {
            filterUser.style.display = user.role === 'admin' ? 'block' : 'none';
            const previous=filterUser.value;
            filterUser.replaceChildren(new Option('Todos los usuarios',''),...Array.from(new Set(history.map(o=>o.user).filter(Boolean))).sort((a,b)=>a.localeCompare(b)).map(name=>new Option(name,name)));
            if(Array.from(filterUser.options).some(o=>o.value===previous)) filterUser.value=previous;
        }
        
        this.filterHistory();
    },

    renderHistoryTable(historyArray) {
        const body = document.getElementById('history-body');
        
        if (historyArray.length === 0) {
            body.innerHTML = '<tr><td colspan="6">No hay pedidos registrados</td></tr>';
            return;
        }

        body.innerHTML = historyArray.map((o) => {
            const originalIdx = window._currentHistory.findIndex(h => h.id === o.id);
            const user = auth.getCurrentUser();
            let adminActions = '';
            
            if (user.role === 'admin') {
                adminActions = `
                    <button class="btn-icon icon-edit" title="Editar" onclick="ui.editOrder(${originalIdx})"><i class="fas fa-edit"></i></button>
                    <button class="btn-icon icon-delete" title="Eliminar" onclick="ui.deleteOrder(${o.id})"><i class="fas fa-trash"></i></button>
                `;
            }

            return `
                <tr>
                    <td class="check-col"><input type="checkbox" class="history-check" value="${o.id}" onchange="ui.toggleBulkBtn('history')"></td>
                    <td onclick="ui.showDetail(${originalIdx})" style="cursor:pointer"><strong>${escapeHtml(o.ref)}</strong></td>
                    <td onclick="ui.showDetail(${originalIdx})" style="cursor:pointer">${o.date.split(' ')[0]}</td>
                    <td onclick="ui.showDetail(${originalIdx})" style="cursor:pointer">${escapeHtml(o.provider)}</td>
                    <td class="actions-cell">
                        <button class="btn-icon" type="button" title="Ver orden" aria-label="Ver orden" onclick="ui.showDetail(${originalIdx})"><i class="fas fa-eye"></i></button>
                        <button class="btn-icon icon-pdf" title="Descargar PDF" onclick="ui.downloadHistoryPdf(${originalIdx})"><i class="fas fa-file-pdf"></i></button>
                        <button class="btn-icon icon-copy" title="Reutilizar" onclick="ui.duplicate(${originalIdx})"><i class="fas fa-redo"></i></button>
                        ${adminActions}
                    </td>
                    <td>${escapeHtml(o.user || 'N/A')}</td>
                </tr>
            `;
        }).join('');
    },

    toggleSelectAll(sourceCheckbox, targetClass) {
        const checkboxes = document.querySelectorAll(`.${targetClass}`);
        checkboxes.forEach(cb => cb.checked = sourceCheckbox.checked);
        
        let type = '';
        if (targetClass === 'history-check') type = 'history';
        if (targetClass === 'prov-check') type = 'providers';
        if (targetClass === 'prod-check') type = 'products';
        
        this.toggleBulkBtn(type);
    },

    toggleBulkBtn(type) {
        let btnId = '';
        let cbClass = '';
        
        if (type === 'history') { btnId = 'btn-bulk-delete-history'; cbClass = 'history-check'; }
        if (type === 'providers') { btnId = 'btn-bulk-delete-prov'; cbClass = 'prov-check'; }
        if (type === 'products') { btnId = 'btn-bulk-delete-prod'; cbClass = 'prod-check'; }

        const checkedCount = document.querySelectorAll(`.${cbClass}:checked`).length;
        document.getElementById(btnId).style.display = checkedCount > 0 ? 'block' : 'none';
    },

    async bulkDelete(type) {
        let cbClass = '';
        let endpoint = '';
        
        if (type === 'history') { cbClass = 'history-check'; endpoint = 'orders.php'; }
        if (type === 'providers') { cbClass = 'prov-check'; endpoint = 'providers.php'; }
        if (type === 'products') { cbClass = 'prod-check'; endpoint = 'products.php'; }

        const checkedBoxes = document.querySelectorAll(`.${cbClass}:checked`);
        const ids = Array.from(checkedBoxes).map(cb => cb.value);

        if (ids.length === 0) return;

        if (confirm(`¿Seguro que deseas eliminar los ${ids.length} elementos seleccionados?`)) {
            // Eliminar secuencialmente (o en batch si el backend lo soporta, por ahora secuencial por compatibilidad)
            for (const id of ids) {
                const result = await api.delete(endpoint, id);
                if (!result?.success) { alert(result?.error || 'No se pudo completar la eliminación.'); break; }
            }
            
            if (type === 'history') this.renderHistory();
            if (type === 'providers') {
                await loadCache();
                await this.renderAdminProviders();
                this.loadProviders();
            }
            if (type === 'products') {
                await loadCache();
                await this.renderAdminProducts();
                this.loadProductsSelect();
            }
            
            this.toggleBulkBtn(type);
            const theadCb = document.querySelector(`th input[type="checkbox"]`);
            if (theadCb) theadCb.checked = false;
        }
    },

    async deleteOrder(id) {
        if(confirm("¿Seguro que deseas eliminar esta orden del historial por completo?")) {
            const result = await api.delete('orders.php', id);
            if (!result?.success) return alert(result?.error || 'No se pudo eliminar.');
            this.renderHistory();
        }
    },

    reuseOrder(idx, edit = false) {
        const order = window._currentHistory?.[idx];
        if (!order || busySaving) return;
        const availableProviders = cache.providers.filter(p => active(p) && p.name === order.provider);
        if (availableProviders.length !== 1) return alert('El proveedor histórico no está activo o no se identifica de forma única. Puedes descargar su PDF desde el historial.');
        const provider = availableProviders[0];
        const items = [];
        for (const old of order.items) {
            const matches = cache.products.filter(p => eligible(p, provider.id) && p.name === old.name && p.unit === old.unit);
            if (matches.length !== 1) return alert('Algún producto de la orden ya no está activo, asociado o identificado de forma única: ' + old.name + '. La orden histórica se conserva.');
            items.push({...matches[0], qty:Number(old.qty), unit_price:edit ? old.unit_price : orderPricing.catalogPrice(matches[0].price), ...(edit ? {line_id:old.line_id} : {})});
        }
        if (currentOrder.length && !confirm('¿Reemplazar la orden en preparación?')) return;
        currentOrder = [];
        editingOrderId = edit ? order.id : null;
        editingOrderRef = edit ? order.ref : null;
        this._tomProvider.setValue(String(provider.id), true);
        this._selectedProvider = String(provider.id);
        this.handleProviderChange();
        currentOrder = items;
        orderManager.setEditMode(edit);
        orderManager.render();
        this.openTab('pedidos');
    },
    editOrder(idx) { this.reuseOrder(idx, true); },

    filterHistory() {
        const ref = document.getElementById('filter-ref').value;
        const prov = document.getElementById('filter-provider').value;
        const userFilter = document.getElementById('filter-user').value;
        const dateStart = document.getElementById('filter-date-start').value;
        const dateEnd = document.getElementById('filter-date-end').value;

        const history = window._currentHistory || [];
        const filtered = history.filter(o => {
            const matchRef = matchesSearch(o.ref,ref);
            const matchProv = matchesSearch(o.provider,prov);
            const matchUser = matchesSearch(o.user,userFilter);
            
            let matchDate = true;
            const orderDate = o.date.split(' ')[0]; // YYYY-MM-DD
            
            if (dateStart && orderDate < dateStart) matchDate = false;
            if (dateEnd && orderDate > dateEnd) matchDate = false;
            
            return matchRef && matchProv && matchUser && matchDate;
        });

        this.renderHistoryTable(filtered);
    },

    clearHistoryFilters() {
        document.getElementById('filter-ref').value = '';
        document.getElementById('filter-provider').value = '';
        document.getElementById('filter-user').value = '';
        document.getElementById('filter-date-start').value = '';
        document.getElementById('filter-date-end').value = '';
        this.renderHistoryTable(window._currentHistory || []);
    },

    sortHistory(column) {
        if (!window._currentHistory) return;
        
        if (this._lastSortCol === column) {
            this._sortAsc = !this._sortAsc;
        } else {
            this._lastSortCol = column;
            this._sortAsc = true;
        }

        window._currentHistory.sort((a, b) => {
            let valA = a[column] ? a[column].toString().toLowerCase() : '';
            let valB = b[column] ? b[column].toString().toLowerCase() : '';
            
            if (column === 'date') {
                valA = new Date(a[column]).getTime();
                valB = new Date(b[column]).getTime();
            }

            if (valA < valB) return this._sortAsc ? -1 : 1;
            if (valA > valB) return this._sortAsc ? 1 : -1;
            return 0;
        });

        this.filterHistory();
    },

    showDetail(idx) {
        const history = window._currentHistory;
        if(!history || !history[idx]) return;
        const o = history[idx];
        document.getElementById('modal-title').innerText = o.ref + ' - ' + o.provider;
        const totals=orderPricing.total(o.items);
        document.getElementById('modal-items').innerHTML = o.items.map(i=>`<p>${escapeHtml(i.name)} · ${escapeHtml(i.qty)} ${escapeHtml(i.unit)} — ${i.unit_price==null?'Sin precio registrado':orderPricing.format(orderPricing.subtotal(i))}</p>`).join('')+
            `<p><strong>${totals.missing && totals.known?'Subtotal conocido':'Total estimado'}: ${totals.known?orderPricing.format(totals.cents):'No disponible'}</strong></p>`;
        document.getElementById('modal-download-pdf').onclick = () => this.downloadHistoryPdf(idx);
        document.getElementById('modal-detalle').style.display = 'block';
    },

    closeModal(modalId) { 
        document.getElementById(modalId).style.display = 'none'; 
    },

    toggleCsv(type) {
        const exp = document.getElementById('export-options');
        const imp = document.getElementById('import-options');
        if (type === 'export') {
            exp.style.display = exp.style.display === 'none' ? 'flex' : 'none';
            imp.style.display = 'none';
        } else if (type === 'import') {
            imp.style.display = imp.style.display === 'none' ? 'flex' : 'none';
            exp.style.display = 'none';
        }
    },

    duplicate(idx) { this.reuseOrder(idx); },
    downloadHistoryPdf(idx) {
        const order = window._currentHistory?.[idx];
        if (order) orderPdf.download(order);
    },

    duplicateProduct(id) {
        const p = cache.products.find(x => x.id == id);
        if(!p) return;
        document.getElementById('admin-prod-id').value = ''; // Empty ID means create new
        document.getElementById('admin-prod-name').value = p.name + ' (Copia)';
        
        if(this._tomAdminProdProvider) {
            this.setAdminProductProviders(p, false);
        } else {
            document.getElementById('admin-prod-provider').value = p.provider_id || '';
        }

        this.setListValue('admin-prod-family',p.family || '');
        this.setListValue('admin-prod-category',p.category || '');
        this.setListValue('admin-prod-subcategory',p.subcategory || '');
        this.setListValue('admin-prod-unit',p.unit || '');
        document.getElementById('admin-prod-price').value = p.price || '';
        
        alert("Producto copiado. Puedes editar los detalles y presionar Guardar para crear el nuevo registro.");
    },

    populateSelect(selectId, dbListType, placeholder) {
        const select = document.getElementById(selectId);
        const data = (cache.lists[dbListType] || []).filter(active);
        
        let html = `<option value="">${placeholder}</option>`;
        html += data.map(item => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`).join('');
        html += `<option value="__new__">+ Crear nuevo...</option>`;
        select.innerHTML = html;
        
        select.onchange = (e) => this.handleNewOption(e.target, dbListType);
    },

    setListValue(selectId, value) {
        const select=document.getElementById(selectId);
        if(!value){select.value='';return;}
        if(!Array.from(select.options).some(o=>o.value===value)) {
            const option=new Option(value+' (no activo)',value);option.dataset.inactive='1';select.add(option);
        }
        select.value=value;
    },
    async handleNewOption(selectElement, dbListType) {
        if (selectElement.value === '__new__') {
            const newItemName = prompt("Ingrese el nombre del nuevo elemento:");
            if (newItemName && newItemName.trim() !== '') {
                const newValue = newItemName.trim();
                
                const result=await api.post('lists.php', { list_type: dbListType, value: newValue });
                if(!result?.success){selectElement.value='';return alert(result?.error||'No se pudo crear la opción.');}
                await loadCache();
                
                const placeholder = selectElement.options[0].text;
                this.populateSelect(selectElement.id, dbListType, placeholder);
                selectElement.value = newValue;
            } else {
                selectElement.value = "";
            }
        }
    },

    async openProviderManager() {
        document.getElementById('modal-proveedores').style.display = 'block';
        this.populateSelect('admin-prov-family', 'families', 'Familia Asociada...');
        this.populateSelect('admin-prov-payment', 'payment_methods', 'Forma de Pago...');
        await this.renderAdminProviders();
    },

    async renderAdminProviders() {
        const records = await api.get('providers.php');
        if (Array.isArray(records)) cache.providers = records.sort((a,b) => a.name.localeCompare(b.name));
        this.drawAdminProviders();
    },
    drawAdminProviders() {
        const providers=this.filterCatalog('providers',cache.providers);
        const tbody = document.getElementById('admin-prov-list');
        tbody.innerHTML = providers.map((p, idx) => `
            <tr class="${active(p) ? '' : 'inactive-row'}">
                <td class="check-col"><input type="checkbox" class="prov-check" value="${p.id}" onchange="ui.toggleBulkBtn('providers')"></td>
                <td>${escapeHtml(p.name)}${!active(p)?' <small class="inactive-tag">Inactivo</small>':''}<small class="mobile-meta">${escapeHtml([p.phone,p.city,p.family].filter(Boolean).join(' · '))}</small></td>
                <td class="catalog-extra">${escapeHtml(p.phone)}</td>
                <td class="catalog-extra">${escapeHtml(p.city || '-')}</td>
                <td class="catalog-extra">${escapeHtml(p.family || '-')}</td>
                <td style="white-space: nowrap;">
                    <button class="btn-icon icon-copy" title="Duplicar" onclick="ui.duplicateProvider(${Number(p.id)})"><i class="fas fa-copy"></i></button>
                    ${this.statusAction('providers',p)}
                    <button class="btn-icon icon-edit" title="Editar" onclick="ui.editAdminProvider(${p.id})"><i class="fas fa-edit"></i></button>
                    <button class="btn-icon icon-delete" title="Eliminar" onclick="ui.removeAdminProvider(${p.id})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="6">No hay proveedores que coincidan.</td></tr>';
        const selectAll=document.getElementById('admin-prov-select-all');
        if(selectAll){selectAll.checked=false;selectAll.indeterminate=false;}
        this.toggleBulkBtn('providers');
    },

    duplicateProvider(id) {
        this.editAdminProvider(id);
        document.getElementById('admin-prov-id').value='';
        document.getElementById('admin-prov-name').value += ' (Copia)';
        document.getElementById('admin-prov-name').focus();
    },

    async saveAdminProvider() {
        const id = document.getElementById('admin-prov-id').value;
        const name = document.getElementById('admin-prov-name').value;
        const phone = document.getElementById('admin-prov-phone').value;
        const email = document.getElementById('admin-prov-email').value;
        const cif = document.getElementById('admin-prov-cif').value;
        const address = document.getElementById('admin-prov-address').value;
        const city = document.getElementById('admin-prov-city').value;
        const contact = document.getElementById('admin-prov-contact').value;
        const family = document.getElementById('admin-prov-family').value;
        const payment = document.getElementById('admin-prov-payment').value;

        if(!name || !phone) return alert("Nombre y Teléfono son obligatorios");

        const payload = { name, phone, email, cif, address, city, contact, family, payment };
        
        let result;
        if(id) {
            payload.id = id;
            result = await api.put('providers.php', payload);
        } else {
            result = await api.post('providers.php', payload);
        }
        if (!result?.success) return alert(result?.error || 'No se pudo guardar.');
        
        this.clearForm('prov');
        await this.renderAdminProviders();
        await loadCache();
        this.loadProviders();
    },

    editAdminProvider(id) {
        const providers = cache.providers;
        const p = providers.find(x => x.id == id);
        if(!p) return;
        document.getElementById('admin-prov-id').value = p.id;
        document.getElementById('admin-prov-name').value = p.name;
        document.getElementById('admin-prov-phone').value = p.phone;
        document.getElementById('admin-prov-email').value = p.email || '';
        document.getElementById('admin-prov-cif').value = p.cif || '';
        document.getElementById('admin-prov-address').value = p.address || '';
        document.getElementById('admin-prov-city').value = p.city || '';
        document.getElementById('admin-prov-contact').value = p.contact || '';
        this.setListValue('admin-prov-family',p.family || '');
        this.setListValue('admin-prov-payment',p.payment || '');
    },

    async removeAdminProvider(id) {
        if(confirm("¿Seguro que deseas eliminar este proveedor?")) {
            const result = await api.delete('providers.php', id);
            if (!result?.success) return alert(result?.error || 'No se pudo eliminar.');
            await this.renderAdminProviders();
            await loadCache();
            this.loadProviders();
        }
    },

    clearForm(type) {
        if(type === 'prov') {
            this.populateSelect('admin-prov-family','families','Familia Asociada...');
            this.populateSelect('admin-prov-payment','payment_methods','Forma de Pago...');
            document.getElementById('admin-prov-id').value = '';
            document.getElementById('admin-prov-name').value = '';
            document.getElementById('admin-prov-phone').value = '';
            document.getElementById('admin-prov-email').value = '';
            document.getElementById('admin-prov-cif').value = '';
            document.getElementById('admin-prov-address').value = '';
            document.getElementById('admin-prov-city').value = '';
            document.getElementById('admin-prov-contact').value = '';
            document.getElementById('admin-prov-family').value = '';
            document.getElementById('admin-prov-payment').value = '';
        } else if(type === 'prod') {
            this.populateSelect('admin-prod-family','families','Familia');
            this.populateSelect('admin-prod-category','categories','Categoría');
            this.populateSelect('admin-prod-subcategory','subcategories','Subcategoría');
            this.populateSelect('admin-prod-unit','units','Ud. Medida');
            document.getElementById('admin-prod-id').value = '';
            document.getElementById('admin-prod-name').value = '';
            if(this._tomAdminProdProvider) {
                this.setAdminProductProviders({},false);
            } else {
                document.getElementById('admin-prod-provider').value = '';
            }
            document.getElementById('admin-prod-family').value = '';
            document.getElementById('admin-prod-category').value = '';
            document.getElementById('admin-prod-subcategory').value = '';
            document.getElementById('admin-prod-unit').value = '';
            document.getElementById('admin-prod-price').value = '';
        } else if(type === 'user') {
            document.getElementById('admin-user-id').value = '';
            document.getElementById('admin-user-fullname').value = '';
            document.getElementById('admin-user-name').value = '';
            document.getElementById('admin-user-pass').value = '';
            document.getElementById('admin-user-role').value = 'user';
        } else if(type === 'pay') {
            document.getElementById('admin-pay-id').value = '';
            document.getElementById('admin-pay-name').value = '';
        }
    },

    // --- CRUD USUARIOS ---
    async openUserManager() {
        document.getElementById('modal-usuarios').style.display = 'block';
        await this.renderAdminUsers();
    },
    async renderAdminUsers() {
        const users = await api.get('users.php');
        window._currentUsers = Array.isArray(users) ? users : [];
        this.drawAdminUsers();
    },
    drawAdminUsers() {
        const users = this.filterCatalog('users',window._currentUsers || []);
        const tbody = document.getElementById('admin-user-list');
        tbody.innerHTML = users.map((u) => `
            <tr class="${active(u)?'':'inactive-row'}">
                <td>${escapeHtml(u.name)}${!active(u)?' <small class="inactive-tag">Inactivo</small>':''}</td><td>${escapeHtml(u.username)}</td><td>${escapeHtml(u.role)}</td>
                <td>
                    ${this.statusAction('users',u)}
                    <button class="btn-icon icon-edit" title="Editar" onclick="ui.editAdminUser(${u.id})"><i class="fas fa-edit"></i></button>
                    <button class="btn-icon icon-delete" title="Eliminar" onclick="ui.removeAdminUser(${u.id})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="4">No hay usuarios que coincidan.</td></tr>';
    },
    async saveAdminUser() {
        const id = document.getElementById('admin-user-id').value;
        const name = document.getElementById('admin-user-fullname').value;
        const username = document.getElementById('admin-user-name').value;
        const password = document.getElementById('admin-user-pass').value;
        const role = document.getElementById('admin-user-role').value;

        if(!name || !username || (!id && !password)) return alert("Faltan datos (Nombre, Usuario y Contraseña son obligatorios al crear)");

        const payload = { name, username, password, role };
        
        let result;
        if(id) {
            payload.id = id;
            result = await api.put('users.php', payload);
        } else {
            result = await api.post('users.php', payload);
        }
        if (!result?.success) return alert(result?.error || 'No se pudo guardar.');
        
        this.clearForm('user');
        await this.renderAdminUsers();
    },
    editAdminUser(id) {
        const users = window._currentUsers || [];
        const u = users.find(x => x.id == id);
        if(!u) return;
        document.getElementById('admin-user-id').value = u.id;
        document.getElementById('admin-user-fullname').value = u.name;
        document.getElementById('admin-user-name').value = u.username;
        document.getElementById('admin-user-pass').value = ''; 
        document.getElementById('admin-user-role').value = u.role;
    },
    async removeAdminUser(id) {
        if(confirm("¿Eliminar usuario?")) {
            const result = await api.delete('users.php', id);
            if (!result?.success) return alert(result?.error || 'No se pudo eliminar.');
            await this.renderAdminUsers();
        }
    },

    // --- CRUD PRODUCTOS ---
    setAdminProductProviders(product, retainInactive) {
        const control=this._tomAdminProdProvider;
        if(!control)return;
        control.clear(true);control.clearOptions();
        const ids=providerIds(product);
        const options=cache.providers.filter(p=>active(p)||(retainInactive && ids.includes(String(p.id))));
        control.addOptions(options.map(p=>({value:String(p.id),text:p.name+(active(p)?'':' (inactivo)')})));
        control.setValue(ids.filter(id=>options.some(p=>String(p.id)===id)),true);
        control.refreshOptions(false);
    },
    async openProductManager() {
        document.getElementById('modal-productos').style.display = 'block';
        
        this.populateSelect('admin-prod-family', 'families', 'Familia');
        this.populateSelect('admin-prod-category', 'categories', 'Categoría');
        this.populateSelect('admin-prod-subcategory', 'subcategories', 'Subcategoría');
        this.populateSelect('admin-prod-unit', 'units', 'Ud. Medida');
        
        const providers = cache.providers;
        const selectProv = document.getElementById('admin-prod-provider');
        if (this._tomAdminProdProvider) { this._tomAdminProdProvider.destroy(); this._tomAdminProdProvider = null; }
        selectProv.replaceChildren(...providers.filter(active).map(p => new Option(p.name,String(p.id))));

        if(!this._tomAdminProdProvider) {
            this._tomAdminProdProvider = new TomSelect("#admin-prod-provider", {
                plugins: ['remove_button'],
                score:selectScore,
                maxItems: null,
                placeholder: "Seleccione Proveedores...",
                sortField: { field: "text", direction: "asc" }
            });
        } else {
            this._tomAdminProdProvider.sync();
        }

        await this.renderAdminProducts();
    },
    async renderAdminProducts() {
        const records = await api.get('products.php');
        if (Array.isArray(records)) cache.products = records.sort((a,b) => a.name.localeCompare(b.name));
        this.drawAdminProducts();
    },
    drawAdminProducts() {
        const products=this.filterCatalog('products',cache.products);
        const tbody = document.getElementById('admin-prod-list');
        tbody.innerHTML = products.map((p) => {
            return `
            <tr class="${active(p) ? '' : 'inactive-row'}">
                <td class="check-col"><input type="checkbox" class="prod-check" value="${p.id}" onchange="ui.toggleBulkBtn('products')"></td>
                <td>${escapeHtml(p.name)}${!active(p)?' <small class="inactive-tag">Inactivo</small>':''}<small class="mobile-meta">${escapeHtml(p.provider_name||'Sin proveedor')} · ${escapeHtml(p.unit)} · ${orderPricing.catalogPrice(p.price)?orderPricing.format(orderPricing.hundredths(p.price)):'Sin precio'}</small></td><td class="catalog-extra">${escapeHtml(p.provider_name || '-')}</td><td class="catalog-extra">${escapeHtml(p.family || '-')}</td>
                <td class="catalog-extra">${escapeHtml(p.unit)}</td><td class="catalog-extra">${orderPricing.catalogPrice(p.price)?orderPricing.format(orderPricing.hundredths(p.price)):'—'}</td>
                <td style="white-space: nowrap;">
                    <button class="btn-icon icon-copy" title="Duplicar" onclick="ui.duplicateProduct(${p.id})"><i class="fas fa-copy"></i></button>
                    ${this.statusAction('products',p)}
                    <button class="btn-icon icon-edit" title="Editar" onclick="ui.editAdminProduct(${p.id})"><i class="fas fa-edit"></i></button>
                    <button class="btn-icon icon-delete" title="Eliminar" onclick="ui.removeAdminProduct(${p.id})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>
        `}).join('') || '<tr><td colspan="7">No hay productos que coincidan.</td></tr>';
        const selectAll=document.getElementById('admin-prod-select-all');
        if(selectAll){selectAll.checked=false;selectAll.indeterminate=false;}
        this.toggleBulkBtn('products');
    },
    async saveAdminProduct() {
        const id = document.getElementById('admin-prod-id').value;
        const name = document.getElementById('admin-prod-name').value;

        let provider_ids = [];
        if(this._tomAdminProdProvider) {
            provider_ids = this._tomAdminProdProvider.getValue();
        } else {
            const sel = document.getElementById('admin-prod-provider');
            provider_ids = Array.from(sel.selectedOptions).map(opt => opt.value);
        }

        const family = document.getElementById('admin-prod-family').value;
        const category = document.getElementById('admin-prod-category').value;
        const subcategory = document.getElementById('admin-prod-subcategory').value;
        const unit = document.getElementById('admin-prod-unit').value;
        const price = document.getElementById('admin-prod-price').value || '0';
        if(orderPricing.hundredths(price)===null || Number(price)>99999999.99)return alert('Introduce un precio válido en euros, con hasta dos decimales.');

        if(!name || !unit) return alert("Nombre y Unidad son obligatorios");

        const payload = { name, provider_ids, family, category, subcategory, unit, price };

        let result;
        if(id) {
            payload.id = id;
            result = await api.put('products.php', payload);
        } else {
            result = await api.post('products.php', payload);
        }
        if (!result?.success) return alert(result?.error || 'No se pudo guardar.');
        
        this.clearForm('prod');
        await this.renderAdminProducts();
        await loadCache();
        this.loadProductsSelect();
    },
    editAdminProduct(id) {
        const products = cache.products;
        const p = products.find(x => x.id == id);
        if(!p) return;
        document.getElementById('admin-prod-id').value = p.id;
        document.getElementById('admin-prod-name').value = p.name;
        
        if(this._tomAdminProdProvider) {
            this.setAdminProductProviders(p, true);
        } else {
            document.getElementById('admin-prod-provider').value = p.provider_id || '';
        }
        
        this.setListValue('admin-prod-family',p.family || '');
        this.setListValue('admin-prod-category',p.category || '');
        this.setListValue('admin-prod-subcategory',p.subcategory || '');
        this.setListValue('admin-prod-unit',p.unit || '');
        document.getElementById('admin-prod-price').value = p.price || '';
    },
    async removeAdminProduct(id) {
        if(confirm("¿Eliminar producto?")) {
            const result = await api.delete('products.php', id);
            if (!result?.success) return alert(result?.error || 'No se pudo eliminar.');
            await this.renderAdminProducts();
            await loadCache();
            this.loadProductsSelect();
        }
    },

    // --- CRUD LISTAS DINÁMICAS ---
    async openPaymentManager() {
        document.getElementById('modal-pagos').style.display = 'block';
        this.clearForm('pay');
        await this.renderAdminPayments();
    },
    async renderAdminPayments() {
        await loadCache();
        this.drawAdminPayments();
    },
    drawAdminPayments() {
        const type = document.getElementById('admin-list-type').value;
        const listItems = this.filterCatalog('lists',cache.lists[type] || []);
        const tbody = document.getElementById('admin-pay-list');
        
        tbody.innerHTML = listItems.map((p) => `
            <tr class="${active(p)?'':'inactive-row'}">
                <td>${escapeHtml(p.name)}${!active(p)?' <small class="inactive-tag">Inactivo</small>':''}</td>
                <td class="actions-cell">
                    ${this.statusAction('lists',p)}
                    <button class="btn-icon icon-edit" title="Editar" onclick="ui.editAdminPayment(${Number(p.id)}, this.dataset.name)" data-name="${escapeHtml(p.name)}"><i class="fas fa-edit"></i></button>
                    <button class="btn-icon icon-delete" title="Eliminar" onclick="ui.removeAdminPayment(${p.id})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="2">No hay opciones que coincidan.</td></tr>';
    },
    async saveAdminPayment() {
        const id = document.getElementById('admin-pay-id').value;
        const name = document.getElementById('admin-pay-name').value;
        const type = document.getElementById('admin-list-type').value;
        if(!name) return;

        const result=id ? await api.put('lists.php',{id,list_type:type,value:name}) : await api.post('lists.php',{list_type:type,value:name});
        if(!result?.success) return alert(result?.error||'No se pudo guardar la opción.');

        this.clearForm('pay');
        await this.renderAdminPayments();
    },
    editAdminPayment(id, name) {
        document.getElementById('admin-pay-id').value = id;
        document.getElementById('admin-pay-name').value = name;
    },
    async removeAdminPayment(id) {
        if(confirm("¿Eliminar este elemento?")) {
            const result=await api.delete('lists.php',id);
            if(!result?.success)return alert(result?.error||'No se pudo eliminar la opción.');
            await this.renderAdminPayments();
        }
    }
};

// --- IMPORTACIÓN Y EXPORTACIÓN CSV ---
const csv = {
    async export(type) {
        let data = [];
        let filename = '';
        if(type === 'products') {
            data = await api.get('products.php') || [];
            filename = 'productos.csv';
        } else if(type === 'providers') {
            data = await api.get('providers.php') || [];
            filename = 'proveedores.csv';
        } else if(type === 'history') {
            const user = auth.getCurrentUser();
            const result = await api.get('orders.php');
        const history = Array.isArray(result) ? result : [];
            
            data = history.map(h => ({
                ref: h.ref, date: h.date, provider: h.provider, user: h.user, 
                items: h.items.map(i => `${i.name} (${i.qty} ${i.unit})`).join(' | ')
            }));
            filename = 'historial_pedidos.csv';
        }

        if(data.length === 0) return alert("No hay datos para exportar.");

        const blob = new Blob([this.encode(data)], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.setAttribute('href', url);
        a.setAttribute('download', filename);
        document.body.appendChild(a);a.click();a.remove();
        setTimeout(()=>window.URL.revokeObjectURL(url),30000);
    },
    encode(data) {
        const headers=Object.keys(data[0]);
        const quote=value=>'"'+String(value??'').replace(/"/g,'""')+'"';
        return '\uFEFF'+[headers.join(';'),...data.map(row=>headers.map(h=>quote(row[h])).join(';'))].join('\r\n');
    },
    decode(buffer) {
        const bytes=new Uint8Array(buffer);
        if(bytes[0]===0xff && bytes[1]===0xfe) return new TextDecoder('utf-16le').decode(buffer);
        if(bytes[0]===0xfe && bytes[1]===0xff) return new TextDecoder('utf-16be').decode(buffer);
        try{return new TextDecoder('utf-8',{fatal:true}).decode(buffer);}
        catch{return new TextDecoder('windows-1252').decode(buffer);}
    },
    parseCSV(text) {
        text=text.replace(/^\uFEFF/,'');
        let p = '', row = [''], ret = [row], i = 0, r = 0, s = !0, l;
        
        const firstLine = text.split('\n')[0];
        let delimiter = ',';
        if ((firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length) {
            delimiter = ';';
        }

        for (l of text) {
            if ('"' === l) {
                if (s && l === p) row[i] += l;
                s = !s;
            } else if (delimiter === l && s) l = row[++i] = '';
            else if ('\n' === l && s) {
                if ('\r' === p) row[i] = row[i].slice(0, -1);
                row = ret[++r] = [l = '']; i = 0;
            } else row[i] += l;
            p = l;
        }
        return ret.filter(r => r.length > 1 || r[0].trim() !== '');
    },

    showLoading(show, message = "Procesando...") {
        let overlay = document.getElementById('csv-loading-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'csv-loading-overlay';
            overlay.style.position = 'fixed';
            overlay.style.top = '0';
            overlay.style.left = '0';
            overlay.style.width = '100vw';
            overlay.style.height = '100vh';
            overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
            overlay.style.color = '#fff';
            overlay.style.display = 'flex';
            overlay.style.flexDirection = 'column';
            overlay.style.alignItems = 'center';
            overlay.style.justifyContent = 'center';
            overlay.style.zIndex = '9999';
            overlay.style.fontSize = '1.5rem';
            
            const spinner = document.createElement('div');
            spinner.style.border = '6px solid #f3f3f3';
            spinner.style.borderTop = '6px solid #e3000f';
            spinner.style.borderRadius = '50%';
            spinner.style.width = '50px';
            spinner.style.height = '50px';
            spinner.style.animation = 'spin 1s linear infinite';
            spinner.style.marginBottom = '20px';
            
            const style = document.createElement('style');
            style.textContent = `@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`;
            document.head.appendChild(style);
            
            const text = document.createElement('div');
            text.id = 'csv-loading-text';
            text.textContent = message;
            
            overlay.appendChild(spinner);
            overlay.appendChild(text);
            document.body.appendChild(overlay);
        }
        
        const textEl = document.getElementById('csv-loading-text');
        if (textEl) textEl.textContent = message;
        
        overlay.style.display = show ? 'flex' : 'none';
    },

    async import(type) {
        const fileInput = document.getElementById('csv-file-input');
        const file = fileInput.files[0];
        if(!file) return alert("Selecciona un archivo CSV primero.");

        const reader = new FileReader();
        reader.onload = async function(e) {
            const text = csv.decode(e.target.result);
            
            const parsedData = csv.parseCSV(text);
            if(parsedData.length < 2) return alert("El archivo está vacío o no tiene datos válidos.");

            // A veces el CSV viene con BOM o espacios extra en la primera columna, asegurémonos de limpiar
            let headers = parsedData[0].map(h => fold(h.replace(/^\uFEFF/, '').trim()));
            
            // Diccionario de mapeo para soportar nombres de columnas en español desde Excel
            const headerMap = {
                'proveedor': 'name',
                'nombre': 'name', // En caso de que se use 'nombre' genérico o para el contacto, priorizamos 'proveedor' para name si existe
                'cif': 'cif',
                'familia': 'family',
                'categoria': 'category',
                'domicilio': 'address',
                'contacto': 'contact',
                'teléfono': 'phone',
                'telefono': 'phone',
                'tel': 'phone',
                'email': 'email',
                'correo': 'email',
                'ciudad': 'city',
                'pago': 'payment',
                // Para productos
                'producto': 'name',
                'unidad': 'unit',
                'ud': 'unit',
                'precio': 'price',
                'subcategoria': 'subcategory'
            };

            // Ajuste específico si hay 'proveedor' (name comercial) y 'nombre' (razón social/contacto)
            if (headers.includes('proveedor') && headers.includes('nombre')) {
                headerMap['nombre'] = 'contact'; // Forzamos que 'nombre' sea contacto si ya hay 'proveedor'
            }

            // Mapear los headers a los nombres esperados por la base de datos
            headers = headers.map(h => headerMap[h] || h);

            let count = 0, failed = 0;

            csv.showLoading(true, `Importando ${type === 'products' ? 'productos' : 'proveedores'}...`);
            
            // Pausa breve para permitir que el navegador dibuje el overlay de carga
            await new Promise(resolve => setTimeout(resolve, 50));

            for(let i=1; i < parsedData.length; i++) {
                const values = parsedData[i];
                let obj = {}; 
                headers.forEach((h, index) => {
                    if(h !== 'id' && h !== '') {
                        obj[h] = values[index] ? values[index].trim() : ''; 
                    }
                });
                
                // Si la fila no tiene nombre válido, saltar
                if (!obj.name || obj.name.trim() === '') continue;

                // Verificación de duplicados básicos en caché
                let isDuplicate = false;
                if (type === 'products' && cache.products.find(p => fold(p.name) === fold(obj.name))) isDuplicate = true;
                if (type === 'providers' && cache.providers.find(p => fold(p.name) === fold(obj.name))) isDuplicate = true;

                if (!isDuplicate) {
                    if (type === 'products') {
                        const ids=String(obj.provider_ids||obj.provider_ids_array||obj.provider_id||'').split(',').map(v=>v.trim()).filter(Boolean);
                        if(ids.length) {
                            if(ids.some(id=>!cache.providers.some(p=>String(p.id)===id))){failed++;continue;}
                            obj.provider_ids=[...new Set(ids)];
                        } else if(obj.provider_name) {
                            const providers=String(obj.provider_name).split(',').map(v=>v.trim()).filter(Boolean).map(name=>cache.providers.find(p=>fold(p.name)===fold(name)));
                            if(providers.some(p=>!p)){failed++;continue;}
                            obj.provider_ids=providers.map(p=>String(p.id));
                        }
                        delete obj.provider_id;
                        // A status toggle is explicit in administration; importing adds records only.
                        delete obj.is_active;
                        const result = await api.post('products.php', obj);
                        if (result?.success) { count++; cache.products.push(obj); } else failed++;
                    }
                    if (type === 'providers') {
                        // El backend requiere 'phone', si no viene en el CSV, le ponemos un guión temporal
                        if (!obj.phone) obj.phone = '-';
                        
                        delete obj.is_active;
                        const result = await api.post('providers.php', obj);
                        if (result?.success) { count++; cache.providers.push(obj); } else failed++;
                    }
                }
                
                // Refrescar UI ocasionalmente durante loops largos
                if (i % 10 === 0) {
                    csv.showLoading(true, `Procesando ${i} de ${parsedData.length - 1}...`);
                    await new Promise(resolve => setTimeout(resolve, 10)); // Yield to main thread
                }
            }

            csv.showLoading(false);
            
            const msg = count === 0 && parsedData.length > 1 
                ? `No se importaron datos. Verifique que los nombres de columnas estén correctos ("name", "unit", etc) o es posible que los registros ya existan en la base de datos.` 
                : `Se han importado ${count} nuevos registros (se omitieron los repetidos o vacíos).`;
                
            alert(msg + (failed ? ' Registros no guardados: ' + failed + '.' : ''));
            
            fileInput.value = '';
            
            // Recargar UI
            await loadCache();
            if(type === 'products') ui.openProductManager();
            if(type === 'providers') ui.openProviderManager();
        };
        reader.readAsArrayBuffer(file);
    }
};

// INICIALIZACIÓN
(function init() {
    document.getElementById('login-logo').src='data:image/jpeg;base64,'+brand.loginImage;
    document.getElementById('header-logo').src='data:image/jpeg;base64,'+brand.logoImage;
    document.getElementById('login-pass').addEventListener('keydown', e => { if(e.key === 'Enter') auth.login(); });
    auth.checkAuth();
})();