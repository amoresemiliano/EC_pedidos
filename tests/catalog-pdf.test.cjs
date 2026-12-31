const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync('order-pdf.js','utf8') + '\nthis.pdf = orderPdf;', context);
test('PDF contains valid cross-reference offsets and multiple A4 pages', () => {
    const result = context.pdf.build({ref:'ORD-0012',provider:'Lácteos & Piñón',date:'2026-12-31',items:Array.from({length:90},(_, i)=>({name:'Queso añejo '+(i+1),qty:2.25,unit:'kg'}))});
    assert.ok(result.startsWith('%PDF-1.4'));
    const position = Number(result.match(/startxref\n(\d+)/)[1]);
    assert.equal(result.slice(position,position+4),'xref');
    const offsets = result.slice(position).split('\n').filter(line=>/^\d{10} 00000 n /.test(line));
    offsets.forEach((line,i)=>assert.ok(result.slice(Number(line.slice(0,10))).startsWith((i+1)+' 0 obj')));
    assert.ok((result.match(/\/Type \/Page /g)||[]).length>1);
    assert.ok(result.includes('4ce16374656f732026205069f1f36e'));
});

test('catalog eligibility excludes inactive records and unrelated providers; order draft uses active catalog', () => {
    const input = {value:'1'};
    const alerts = [];
    const sandbox = vm.createContext({document:{getElementById:id=>id==='provider-select'?input:{value:''}},alert:m=>alerts.push(m)});
    vm.runInContext(fs.readFileSync('app.js','utf8').split('// INICIALIZACIÓN')[0] + '\nthis.testApi={eligible,active,orderManager,setData:(c,o)=>{cache=c;currentOrder=o;}};', sandbox);
    const {eligible,active,orderManager,setData}=sandbox.testApi;
    const a={id:1,name:'Proveedor A',phone:'34600000000',is_active:1};
    const p={id:11,name:'Tomate',unit:'kg',provider_ids_array:['1'],is_active:1};
    const q={id:12,name:'Queso',unit:'kg',provider_ids_array:['2'],is_active:1};
    const r={id:13,name:'Viejo',unit:'kg',provider_ids_array:['1'],is_active:0};
    assert.equal(eligible(p,1),true);assert.equal(eligible(q,1),false);assert.equal(eligible(r,1),false);
    assert.equal(active({is_active:'0'}),false);assert.equal(active({is_active:null}),true);
    setData({providers:[a],products:[p,q,r]},[{...p,qty:2.25}]);
    assert.equal(orderManager.draft().items[0].name,'Tomate');
    setData({providers:[a],products:[p,q,r]},[{...r,qty:2.25}]);
    assert.equal(orderManager.draft(),null);
    setData({providers:[{...a,is_active:0}],products:[p,q,r]},[{...p,qty:2.25}]);
    assert.equal(orderManager.draft(),null);
    assert.equal(alerts.length,2);
});
