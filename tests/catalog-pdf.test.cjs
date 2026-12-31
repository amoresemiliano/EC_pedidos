const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const brandSrc=fs.readFileSync('brand.js','utf8');
const pdfSrc=fs.readFileSync('order-pdf.js','utf8');
const appSrc=fs.readFileSync('app.js','utf8').split('// INICIALIZACIÓN')[0];
const runtime=(extra={})=>{
    const sandbox=vm.createContext({atob,TextDecoder,TextEncoder,...extra});
    vm.runInContext(brandSrc+'\n'+pdfSrc+'\n'+appSrc+'\nthis.testApi={orderPdf,orderPricing,eligible,active,providerIds,matchesSearch,ui,csv,orderManager,api,setData:(c,o=[])=>{cache=c;currentOrder=o;},setUser:u=>{sessionUser=u;}};',sandbox);
    return sandbox.testApi;
};
test('PDF includes logo, valid cross-reference offsets and multiple A4 pages',()=>{
    const {orderPdf}=runtime();
    const result=orderPdf.build({ref:'ORD-0012',provider:'Lácteos & Piñón',date:'2026-12-31',items:Array.from({length:90},(_,i)=>({name:'Queso añejo '+(i+1),qty:2.25,unit:'kg',unit_price:'3.20'}))});
    assert.ok(result.startsWith('%PDF-1.4'));
    const position=Number(result.match(/startxref\n(\d+)/)[1]);
    assert.equal(result.slice(position,position+4),'xref');
    result.slice(position).split('\n').filter(line=>/^\d{10} 00000 n /.test(line)).forEach((line,i)=>assert.ok(result.slice(Number(line.slice(0,10))).startsWith((i+1)+' 0 obj')));
    assert.ok((result.match(/\/Type \/Page /g)||[]).length>1);
    assert.ok(result.includes('/Subtype /Image'));
    assert.ok(result.includes('4ce16374656f732026205069f1f36e'));
});
test('PDF repeats business details and brand icons on every page',()=>{
    const {orderPdf}=runtime();
    const result=orderPdf.build({ref:'ORD-PRUEBA',provider:'Proveedor de prueba',date:'2026-12-31',items:Array.from({length:99},(_,i)=>({name:'Producto '+i,qty:3,unit:'kg',unit_price:'2.30'}))});
    const pages=(result.match(/\/Type \/Page /g)||[]).length;
    for(const value of ['administracion@el-criollo.com','Calle Palencia 06, Madrid. 28020.','+34 607 74 03 58','www.el-criollo.com','Lunes a sábados 11 a 23 hs','Tacos hechos con mucho amor, pasión y nuestro ADN 100% MEXA']){
        const encoded=Buffer.from(value,'latin1').toString('hex');
        assert.equal(result.split(encoded).length-1,pages);
    }
    assert.equal((result.match(/\/FooterIcons Do/g)||[]).length,pages);
});
test('price snapshots: exact cent arithmetic, missing prices, no invented zero',()=>{
    const {orderPricing:p}=runtime();
    assert.equal(p.catalogPrice('0.00'),null);
    assert.equal(p.catalogPrice('2.99'),'2.99');
    assert.equal(p.subtotal({qty:'2.25',unit_price:'3.20'}),720n);
    assert.equal(p.subtotal({qty:'0.50',unit_price:'0.01'}),1n);
    assert.equal(p.total([{qty:3,unit_price:'1.05'},{qty:2,unit_price:null}]).cents,315n);
    assert.equal(p.total([{qty:2,unit_price:null}]).missing,1);
    assert.equal(p.total([{qty:2,unit_price:null}]).known,0);
});
test('accent, case and ñ insensitive search; provider IDs stay strictly matched',()=>{
    const {eligible,matchesSearch,active,providerIds}=runtime();
    assert.equal(matchesSearch('Maíz Maya','maiz maya'),true);
    assert.equal(matchesSearch('Piñón y limón','PINON LIMON'),true);
    assert.equal(matchesSearch('Maíz Maya','maiz otro'),false);
    assert.equal(eligible({provider_ids_array:['7'],is_active:null},7),true);
    assert.equal(eligible({provider_ids_array:['17'],is_active:1},7),false);
    assert.equal(eligible({provider_ids_array:['7'],is_active:0},7),false);
    assert.equal(active({is_active:'0'}),false);
    assert.equal(providerIds({provider_ids:'6, 7',provider_ids_array:[]}).join(','),'6,7');
});
test('catalog selector explicitly enables after initial disabled state and filters on each change',()=>{
    const fields={};
    const document={getElementById:id=>fields[id]||=( {value:'',disabled:false,style:{},textContent:''} )};
    class MockTomSelect{
        constructor(el,options){this.el=el;this.settings=options;this.options=[];this.control_input={};this.isDisabled=el.disabled;}
        getValue(){return this.el.value;}
        setValue(v,silent){this.el.value=String(v);if(!silent)this.settings.onChange?.(v);}
        clear(silent){this.setValue('',silent);}
        clearOptions(){this.options=[];}
        addOptions(opts){this.options.push(...opts);}
        enable(){this.isDisabled=false;this.el.disabled=false;}
        disable(){this.isDisabled=true;this.el.disabled=true;}
        refreshOptions(){}
    }
    const {ui,setData,orderManager}=runtime({document,TomSelect:MockTomSelect,alert:()=>{}});
    const providers=[{id:7,name:'Maíz Maya',is_active:null},{id:8,name:'Otro',is_active:1}];
    const products=[{id:1,name:'Totopos',unit:'ud',price:'3.25',provider_ids_array:['7'],is_active:null},{id:2,name:'Limón',unit:'kg',provider_ids_array:['8'],is_active:1},{id:3,name:'Viejo',provider_ids_array:['7'],is_active:0}];
    setData({providers,products,lists:{}});
    ui.loadProductsSelect('');
    assert.equal(ui._tomProduct.isDisabled,true);
    ui.loadProviders();ui._tomProvider.setValue('7');
    assert.equal(ui._tomProduct.isDisabled,false);
    assert.equal(ui._tomProduct.options.map(x=>x.text).join(','),'Totopos');
    ui._tomProvider.setValue('8');
    assert.equal(ui._tomProduct.options.map(x=>x.text).join(','),'Limón');
    ui._tomProvider.setValue('7');setData({providers,products,lists:{}},[{...products[0],qty:2}]);
    assert.equal(orderManager.draft().items[0].unit_price,'3.25');
});
test('CSV uses UTF-8 BOM and CRLF, preserves ñ, accents and escaped quotes, reads Windows-1252',()=>{
    const {csv}=runtime();
    const encoded=csv.encode([{name:'Maíz, piñón "especial"',family:'Cárnicos'}]);
    assert.equal(encoded.charCodeAt(0),0xfeff);
    assert.ok(encoded.includes('\r\n'));
    const rows=csv.parseCSV(encoded);
    assert.equal(rows[1][0],'Maíz, piñón "especial"');
    assert.equal(rows[1][1],'Cárnicos');
    assert.equal(csv.decode(Uint8Array.from([0x4d,0x61,0xed,0x7a]).buffer),'Maíz');
});
test('PDF contact data is in the header and website/tagline stay in the footer',()=>{
    const {orderPdf}=runtime();
    const result=orderPdf.build({provider:'Proveedor de prueba',date:'2026-12-31',items:[]});
    function pos(value){
        const encoded=Buffer.from(value,'latin1').toString('hex');
        const match=result.match(new RegExp('1 0 0 1 ([0-9.]+) ([0-9.]+) Tm <'+encoded+'>'));
        assert.ok(match,value);
        return match.slice(1).map(Number);
    }
    assert.equal(pos('PROVEEDOR')[1],pos('TAQUERÍA MARAVILLAS')[1]);
    for(const value of ['Calle Palencia 06, Madrid. 28020.','Lunes a sábados 11 a 23 hs','Tel. +34 607 74 03 58','administracion@el-criollo.com']){
        assert.equal(pos(value)[0],315);
        assert.ok(pos(value)[1]>pos('PRODUCTO')[1]);
    }
    assert.ok(pos('www.el-criollo.com')[1]<67);
    assert.ok(pos('Tacos hechos con mucho amor, pasión y nuestro ADN 100% MEXA')[1]<67);
});
test('provider search is in the modal header, filters without accents and clears',()=>{
    const html=fs.readFileSync('index.html','utf8');
    const modal=html.slice(html.indexOf('id="modal-proveedores"'),html.indexOf('id="admin-prov-list"'));
    assert.match(modal,/class="admin-toolbar"[\s\S]*?id="admin-prov-search"[\s\S]*?drawAdminProviders\(\)[\s\S]*?clearForm\('prov'\)[\s\S]*?id="admin-prov-id"/);
    const field={value:'maiz maya',focus(){}};
    const {ui}=runtime({document:{getElementById:id=>id==='admin-prov-search'?field:null}});
    const records=[{name:'Maíz Maya'},{name:'Abarrotes'}];
    assert.equal(ui.filterCatalog('providers',records).map(r=>r.name).join(','),'Maíz Maya');
    ui.clearSearch('admin-prov-search',()=>{});
    assert.equal(ui.filterCatalog('providers',records).length,2);
});
test('catalog status combines with accent-insensitive search in all four admin modals',()=>{
    const html=fs.readFileSync('index.html','utf8');
    const fields={};
    const {ui}=runtime({document:{getElementById:id=>fields[id]||null}});
    const records=[
        {id:1,name:'Maíz',is_active:1},
        {id:2,name:'Maíz añejo',is_active:'0'},
        {id:3,name:'Limón',is_active:'1'},
        {id:4,name:'Piñón',is_active:0}
    ];
    for(const [type,prefix,method] of [['products','prod','drawAdminProducts'],['providers','prov','drawAdminProviders'],['users','user','drawAdminUsers'],['lists','pay','drawAdminPayments']]){
        const select=html.match(new RegExp('<select id="admin-'+prefix+'-status"[^>]+>[\\s\\S]*?</select>'))?.[0];
        assert.ok(select);
        assert.ok(select.includes('onchange="ui.'+method+'()"'));
        for(const status of ['all','active','inactive']) assert.ok(select.includes('value="'+status+'"'));
        const search=fields['admin-'+prefix+'-search']={value:'',focus(){}};
        const state=fields['admin-'+prefix+'-status']={value:'all'};
        const ids=()=>ui.filterCatalog(type,records).map(r=>r.id).join(',');
        assert.equal(ids(),'1,2,3,4');
        state.value='active';assert.equal(ids(),'1,3');
        state.value='inactive';assert.equal(ids(),'2,4');
        search.value='maiz';assert.equal(ids(),'2');
        state.value='active';assert.equal(ids(),'1');
        state.value='all';assert.equal(ids(),'1,2');
        state.value='inactive';ui.clearSearch('admin-'+prefix+'-search',()=>{});
        assert.equal(ids(),'2,4');
        records[1].is_active=1;assert.equal(ids(),'4');
        records[1].is_active='0';
    }
});
test('all four compact modal headers have search, status and the correct accessible actions',()=>{
    const html=fs.readFileSync('index.html','utf8');
    for(const [modal,prefix,save,draw] of [
        ['proveedores','prov','saveAdminProvider','drawAdminProviders'],
        ['productos','prod','saveAdminProduct','drawAdminProducts'],
        ['usuarios','user','saveAdminUser','drawAdminUsers'],
        ['pagos','pay','saveAdminPayment','drawAdminPayments']
    ]){
        const start=html.indexOf('id="modal-'+modal+'"');
        const end=html.indexOf('id="admin-'+prefix+'-id"',start);
        const header=html.slice(start,end);
        assert.ok(header.includes('class="admin-toolbar"'));
        assert.ok(header.includes('class="fas fa-search catalog-search-icon"'));
        assert.ok(header.includes('id="admin-'+prefix+'-search"'));
        assert.ok(header.includes('id="admin-'+prefix+'-status"'));
        assert.ok(header.includes('oninput="ui.'+draw+'()"'));
        assert.ok(header.includes('onclick="ui.'+save+'()"'));
        assert.ok(header.includes("ui.clearForm('"+prefix+"')"));
        assert.ok(header.includes("ui.closeModal('modal-"+modal+"')"));
        for(const label of ['Guardar','Limpiar formulario','Cerrar']) assert.ok(header.includes('aria-label="'+label+'"'));
    }
});
test('users and list options filter from cached records, and list reset retains selected list and filter',()=>{
    const fields={};
    const document={getElementById:id=>fields[id]||=( {value:'',innerHTML:''} )};
    const window={_currentUsers:[{id:1,name:'Usuario uno',username:'jose',role:'user',is_active:1},{id:2,name:'Usuario dos',username:'maria',role:'user',is_active:0}]};
    const {ui,setUser,setData}=runtime({document,window});
    setUser({id:99,role:'admin'});
    fields['admin-user-search']={value:'maria'};
    fields['admin-user-status']={value:'inactive'};
    ui.drawAdminUsers();
    assert.match(fields['admin-user-list'].innerHTML,/Usuario dos/);
    assert.doesNotMatch(fields['admin-user-list'].innerHTML,/Usuario uno/);
    fields['admin-user-status'].value='active';ui.drawAdminUsers();
    assert.match(fields['admin-user-list'].innerHTML,/No hay usuarios/);
    setData({products:[],providers:[],lists:{families:[{id:1,name:'Condimentos',is_active:1},{id:2,name:'Piñones',is_active:0}]}});
    fields['admin-list-type']={value:'families'};
    fields['admin-pay-search']={value:'pinon'};
    fields['admin-pay-status']={value:'inactive'};
    fields['admin-pay-id']={value:'2'};fields['admin-pay-name']={value:'Piñones'};
    ui.drawAdminPayments();
    assert.match(fields['admin-pay-list'].innerHTML,/Piñones/);
    assert.doesNotMatch(fields['admin-pay-list'].innerHTML,/Condimentos/);
    ui.clearForm('pay');
    assert.equal(fields['admin-pay-id'].value,'');
    assert.equal(fields['admin-pay-name'].value,'');
    assert.equal(fields['admin-list-type'].value,'families');
    assert.equal(fields['admin-pay-status'].value,'inactive');
    assert.equal(fields['admin-pay-search'].value,'pinon');
});
