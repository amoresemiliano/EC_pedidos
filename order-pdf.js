/* Exact cent arithmetic for catalog estimates and saved historical prices. */
const orderPricing = (() => {
    function hundredths(value) {
        if (value === null || value === undefined || String(value).trim() === '') return null;
        const match = String(value).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
        if (!match) return null;
        return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
    }
    function catalogPrice(value) {
        const cents = hundredths(value);
        return cents !== null && cents > 0n ? String(value) : null;
    }
    function subtotal(item) {
        const qty = hundredths(item.qty), price = hundredths(item.unit_price);
        return qty === null || price === null ? null : (qty * price + 50n) / 100n;
    }
    function total(items = []) {
        let cents = 0n, missing = 0;
        for (const item of items) {
            const line = subtotal(item);
            if (line === null) missing++;
            else cents += line;
        }
        return {cents, missing, known: items.length - missing};
    }
    function format(cents) {
        if (cents === null || cents === undefined) return '—';
        return (cents / 100n).toLocaleString('es-ES') + ',' + String(cents % 100n).padStart(2, '0') + ' €';
    }
    return {hundredths, catalogPrice, subtotal, total, format};
})();

/* Standalone, dependency-free A4 purchase order. All PDF streams are ASCII. */
const orderPdf = (() => {
    const cp1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
    const hex = value => Array.from(String(value ?? '').normalize('NFC')).map(ch => {
        const code = ch.codePointAt(0), ext = cp1252.indexOf(ch);
        return (code >= 32 && code <= 255 ? code : ext >= 0 ? ext + 128 : 63).toString(16).padStart(2, '0');
    }).join('');
    // Conservative Helvetica widths for text wrapping; numeric amounts use standard digit widths.
    const width = (value, size) => [...String(value ?? '')].reduce((a,c) =>
        a + (/[ilI.,:;!|' ]/.test(c) ? .29 : /[MW@%]/.test(c) ? .90 : /[A-ZÁÉÍÓÚÑ]/.test(c) ? .70 : /[0-9€]/.test(c) ? .556 : .56), 0) * size;
    function wrap(value, maxWidth, size) {
        const words = String(value ?? '').replace(/\s+/g,' ').trim().split(' ');
        const lines = []; let line = '';
        for (let word of words) {
            if (line && width(line + ' ' + word, size) > maxWidth) { lines.push(line); line = ''; }
            while (width(word, size) > maxWidth) {
                let end = 1;
                while (end < word.length && width(word.slice(0,end+1),size) <= maxWidth) end++;
                lines.push(word.slice(0,end)); word=word.slice(end);
            }
            if (word) line += (line ? ' ' : '') + word;
        }
        if (line || !lines.length) lines.push(line);
        return lines;
    }

    function build(order) {
        const W=595.28, H=841.89;
        const pages=[];
        const footerTop=67, bodyFloor=footerTop+17, totalFloor=footerTop+53;
        let ops,y;
        const ink='0.06 0.09 0.16', muted='0.40 0.44 0.49', green='0.015 0.25 0.18';
        const text=(x,y,size,value,bold=false,color=ink) =>
            ops.push(`BT /${bold?'F2':'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm <${hex(value)}> Tj ET`);
        const right=(edge,y,size,value,bold=false,max=84) => {
            const fitted=Math.min(size,max/Math.max(1,width(value,1)));
            text(edge-width(value,fitted),y,fitted,value,bold);
        };
        const rect=(x,y,w,h,color)=>ops.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
        const rule=y=>ops.push(`0.89 0.91 0.92 RG 0.6 w 40 ${y} m 555 ${y} l S`);
        const reference=order.ref || 'BORRADOR';
        const logoW=122, logoH=logoW*brand.logoHeight/brand.logoWidth;
        function start() {
            ops=[];
            ops.push(`q ${logoW} 0 0 ${logoH.toFixed(2)} 40 ${(812-logoH).toFixed(2)} cm /Logo Do Q`);
            const headerBottom=812-logoH-14;
            rule(headerBottom);
            text(40,headerBottom-32,23,'Orden de compra',true);
            text(40,headerBottom-53,10,'Referencia: '+reference);
            text(365,headerBottom-53,10,'Fecha: '+String(order.date||'').split(' ')[0]);
            text(40,headerBottom-78,10,'PROVEEDOR',true,muted);
            text(315,headerBottom-78,10,brand.name.toUpperCase(),true,muted);
            const contactLines=[brand.address,brand.hours,'Tel. '+brand.phone,brand.email];
            let contactY=headerBottom-96;
            for(const detail of contactLines){
                for(const row of wrap(detail,240,10)){text(315,contactY,10,row);contactY-=15;}
            }
            y=headerBottom-96;
            for(const row of wrap(order.provider,250,13)){text(40,y,13,row,true);y-=16;}
            if(order.phone){
                for(const row of wrap('Teléfono proveedor: '+order.phone,250,10)){text(40,y,10,row);y-=15;}
            }
            y=Math.min(y,contactY)-8;
            rect(40,y-26,515,26,'0.95 0.96 0.97');
            text(50,y-16,9,'PRODUCTO',true);
            right(316,y-16,9,'CANT.',true,50);
            text(326,y-16,9,'UNIDAD',true);
            right(460,y-16,9,'P. UNITARIO',true,78);
            right(545,y-16,9,'SUBTOTAL',true,80);
            y-=38;
        }
        const finish=()=>pages.push(ops);
        start();
        const items=order.items || [];
        for(const [index,item] of items.entries()) {
            const names=wrap(item.name,212,10), units=wrap(item.unit,53,9);
            const rows=Math.max(names.length,units.length);
            // Keep a whole ordinary item together when a new page is needed.
            if(y-rows*14<(index===items.length-1?totalFloor+10:bodyFloor+10) && rows<20){finish();start();}
            for(let i=0;i<rows;i++){
                if(y<bodyFloor){finish();start();}
                text(50,y,10,names[i]||'');
                if(i===0){
                    right(316,y,9,String(item.qty),false,52);
                    right(460,y,9,orderPricing.format(orderPricing.hundredths(item.unit_price)),false,78);
                    right(545,y,9,orderPricing.format(orderPricing.subtotal(item)),false,80);
                }
                text(326,y,9,units[i]||'');y-=14;
            }
            rule(y+4);y-=10;
        }
        const totals=orderPricing.total(items);
        if(y<totalFloor){finish();start();}
        const totalText=totals.known ? orderPricing.format(totals.cents) : 'No disponible';
        rect(40,y-25,515,34,'0.93 0.97 0.95');
        text(50,y-12,11,totals.missing ? (totals.known?'Subtotal conocido':'Total estimado') : 'Total estimado',true,green);
        right(545,y-12,13,totalText,true,180);
        y-=39;
        if(totals.missing) text(40,y,9,`${totals.missing} línea(s) sin precio registrado; no incluidas en el total.`,false,muted);
        else text(40,y,9,'Importes orientativos según los precios registrados en la orden.',false,muted);
        finish();
        const imageObject=(data,w,h)=>{
            const bytes=Array.from(atob(data),ch=>ch.charCodeAt(0).toString(16).padStart(2,'0')).join('')+'>';
            return `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${bytes.length} >>\nstream\n${bytes}\nendstream`;
        };
        const objects=[
            '<< /Type /Catalog /Pages 2 0 R >>','',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
            imageObject(brand.logoImage,brand.logoWidth,brand.logoHeight),
            imageObject(brand.footerIcons,brand.footerIconsWidth,brand.footerIconsHeight)
        ];
        const kids=[];
        pages.forEach((commands,i)=>{
            ops=commands;
            // Footer repeated on every page. Reserve vertical room above it before pagination.
            rect(40,footerTop-2,515,2,'0.96 0.73 0.17');
            text(40,49,10,brand.tagline,true,green);
            const iconsH=13, iconsW=iconsH*brand.footerIconsWidth/brand.footerIconsHeight;
            const iconsX=Math.min(555-iconsW,40+width(brand.tagline,10)+7);
            ops.push(`q ${iconsW.toFixed(2)} 0 0 ${iconsH} ${iconsX.toFixed(2)} 45 cm /FooterIcons Do Q`);
            text(40,29,9,brand.website,false,green);
            right(555,29,8,`Página ${i+1} de ${pages.length}`,false,110);
            const pageId=objects.length+1;
            kids.push(pageId+' 0 R');
            const stream=commands.join('\n')+'\n';
            objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R /FooterIcons 6 0 R >> >> /Contents ${pageId+1} 0 R >>`);
            objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
        });
        objects[1]=`<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`;
        let pdf='%PDF-1.4\n';const offsets=[0];
        objects.forEach((object,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;});
        const xref=pdf.length;
        pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
        offsets.slice(1).forEach(offset=>pdf+=`${String(offset).padStart(10,'0')} 00000 n \n`);
        pdf+=`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return pdf;
    }
    function download(order) {
        const blob=new Blob([build(order)],{type:'application/pdf'});
        const url=URL.createObjectURL(blob), link=document.createElement('a');
        link.href=url;link.download='orden-'+String(order.ref||'borrador').replace(/[^a-zA-Z0-9_-]/g,'-')+'.pdf';
        document.body.appendChild(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
    return {build,download};
})();
