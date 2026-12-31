/* Standalone, dependency-free A4 purchase-order PDF. All PDF streams are ASCII. */
const orderPdf = (() => {
    const cp1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
    const hex = value => Array.from(String(value ?? '').normalize('NFC')).map(ch => {
        const code = ch.codePointAt(0);
        const ext = cp1252.indexOf(ch);
        return (code >= 32 && code <= 255 ? code : ext >= 0 ? ext + 128 : 63).toString(16).padStart(2, '0');
    }).join('');
    const wrap = (value, limit) => {
        const words = String(value ?? '').replace(/\s+/g, ' ').trim().split(' ');
        const lines = [];
        let line = '';
        for (let word of words) {
            if (line && line.length + word.length + 1 > limit) { lines.push(line); line = ''; }
            while (word.length > limit) { lines.push(word.slice(0, limit)); word = word.slice(limit); }
            if (word) line += (line ? ' ' : '') + word;
        }
        if (line || !lines.length) lines.push(line);
        return lines;
    };

    function build(order) {
        const W = 595.28, H = 841.89;
        const pages = [];
        let ops, y;
        const text = (x, y, size, value, bold = false, color = '0.06 0.09 0.16') =>
            ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x} ${y} Tm <${hex(value)}> Tj ET`);
        const rect = (x, y, w, h, color) => ops.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
        const line = y => ops.push(`0.89 0.91 0.92 RG 0.6 w 40 ${y} m 555 ${y} l S`);
        const reference = order.ref || 'BORRADOR';
        const start = () => {
            ops = [];
            rect(40, 788, 5, 26, '0.886 0.137 0.102');
            text(56, 801, 16, 'EL CRIOLLO', true);
            text(56, 787, 9, 'COMPRAS', false, '0.42 0.45 0.50');
            text(40, 746, 24, 'Orden de compra', true);
            text(40, 723, 11, 'Referencia: ' + reference);
            text(360, 723, 11, 'Fecha: ' + String(order.date || '').split(' ')[0]);
            text(40, 696, 10, 'PROVEEDOR', true, '0.42 0.45 0.50');
            y = 676;
            for (const row of wrap(order.provider, 35)) { text(40, y, 14, row, true); y -= 18; }
            if (order.phone) { text(40, y, 10, 'Teléfono: ' + order.phone); y -= 15; }
            y -= 10;
            rect(40, y - 26, 515, 26, '0.95 0.96 0.97');
            text(51, y - 16, 10, 'PRODUCTO', true);
            text(390, y - 16, 10, 'CANTIDAD', true);
            text(477, y - 16, 10, 'UNIDAD', true);
            y -= 38;
        };
        const finish = () => { pages.push(ops); };
        start();
        (order.items || []).forEach(item => {
            const names = wrap(item.name, 33);
            const units = wrap(item.unit, 8);
            const quantities = wrap(item.qty, 12);
            const rows = Math.max(names.length, units.length, quantities.length);
            for (let i = 0; i < rows; i++) {
                if (y < 75) { finish(); start(); }
                text(51, y, 10, names[i] || '');
                text(390, y, 10, quantities[i] || '');
                text(477, y, 10, units[i] || '');
                y -= 15;
            }
            line(y + 4);
            y -= 10;
        });
        finish();
        const objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
        ];
        const kids = [];
        pages.forEach((commands, i) => {
            ops = commands;
            line(52);
            text(40, 34, 9, 'El Criollo · Orden de compra', false, '0.42 0.45 0.50');
            text(465, 34, 9, `Página ${i + 1} de ${pages.length}`);
            const pageId = objects.length + 1;
            kids.push(pageId + ' 0 R');
            const stream = commands.join('\n') + '\n';
            objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
            objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
        });
        objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`;
        let pdf = '%PDF-1.4\n';
        const offsets = [0];
        objects.forEach((object, i) => {
            offsets.push(pdf.length);
            pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
        });
        const xref = pdf.length;
        pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
        offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
        pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return pdf;
    }

    function download(order) {
        const blob = new Blob([build(order)], {type:'application/pdf'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const safe = String(order.ref || 'borrador').replace(/[^a-zA-Z0-9_-]/g, '-');
        link.href = url;
        link.download = `orden-${safe}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    return {build, download};
})();
