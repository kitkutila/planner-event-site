/* ============================ PDF без библиотек: A4, кириллица (Carlito), таблицы, фото ============================ */
const PDF = (() => {
  let FONTS = null;
  const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  function parseTTF(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = dv.getUint16(4), tb = {};
    for (let i = 0; i < n; i++) { const o = 12 + i * 16; tb[String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3])] = dv.getUint32(o + 8); }
    const upm = dv.getUint16(tb.head + 18), asc = dv.getInt16(tb.hhea + 4), desc = dv.getInt16(tb.hhea + 6), nhm = dv.getUint16(tb.hhea + 34), ng = dv.getUint16(tb.maxp + 4);
    const bbox = [dv.getInt16(tb.head + 36), dv.getInt16(tb.head + 38), dv.getInt16(tb.head + 40), dv.getInt16(tb.head + 42)];
    const adv = new Uint16Array(ng); let last = 0;
    for (let g = 0; g < ng; g++) { if (g < nhm) last = dv.getUint16(tb.hmtx + g * 4); adv[g] = last; }
    const map = new Map(), cm = tb.cmap, nt = dv.getUint16(cm + 2); let sub = 0;
    for (let i = 0; i < nt; i++) { const p = dv.getUint16(cm + 4 + i * 8), e = dv.getUint16(cm + 6 + i * 8), off = dv.getUint32(cm + 8 + i * 8);
      if (dv.getUint16(cm + off) === 4 && ((p === 3 && e === 1) || (p === 0 && !sub))) sub = cm + off; }
    if (sub) { const seg = dv.getUint16(sub + 6) / 2, eo = sub + 14, so = eo + seg * 2 + 2, ido = so + seg * 2, ro = ido + seg * 2;
      for (let s = 0; s < seg; s++) { const end = dv.getUint16(eo + s * 2), st = dv.getUint16(so + s * 2), d = dv.getInt16(ido + s * 2), r = dv.getUint16(ro + s * 2);
        for (let c = st; c <= end && c !== 0xffff; c++) { let g;
          if (!r) g = (c + d) & 0xffff; else { const a = ro + s * 2 + r + (c - st) * 2; g = dv.getUint16(a); if (g) g = (g + d) & 0xffff; }
          if (g) map.set(c, g); } } }
    return { bytes, upm, asc, desc, adv, map, bbox, used: new Map() };
  }
  async function fonts() {
    if (FONTS) return FONTS;
    const m = await import(new URL("pdf-fonts.js", import.meta.url).href);
    FONTS = { r: parseTTF(b64bytes(m.default.r)), b: parseTTF(b64bytes(m.default.b)) };
    return FONTS;
  }
  const SUBST = { "✓": "+", "✗": "−", "✔": "+", "₽": "₽", "\u00a0": " ", "\u202f": " " };
  function gids(f, s) { const out = []; for (const ch of String(s ?? "")) { const c = (SUBST[ch] ?? ch).codePointAt(0); let g = f.map.get(c);
      if (!g) g = f.map.get(63) || 0; else f.used.set(g, String.fromCodePoint(c)); out.push(g); } return out; }
  const tw = (f, s, sz) => gids(f, s).reduce((w, g) => w + f.adv[g], 0) * sz / f.upm;
  const hex = (f, s) => "<" + gids(f, s).map((g) => g.toString(16).padStart(4, "0")).join("") + ">";
  const rgb = (h) => { h = (h || "000000").replace("#", ""); return [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(" "); };
  function jpegInfo(b) { let i = 2; while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], c: b[i + 9] };
      i += 2 + len; } return null; }

  // документ: A4, поля 48pt; всё рисуется сразу в потоки страниц
  async function doc() {
    const F = await fonts(); F.r.used = new Map(); F.b.used = new Map();
    const W = 595.28, H = 841.89, M = 48, CW = W - 2 * M, pages = [], imgs = [];
    let ops = null, y = 0;
    const page = () => { ops = []; pages.push(ops); y = H - M; };
    const need = (h) => { if (!ops || y - h < M + 20) page(); };
    const text = (x, yy, s, o = {}) => { const f = o.b ? F.b : F.r; ops.push(`BT /${o.b ? "F2" : "F1"} ${o.sz || 10} Tf ${rgb(o.color)} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td ${hex(f, s)} Tj ET`); };
    // перенос строк по словам; runs: [{t, b, color}]
    function lines(runs, sz, width) {
      const words = []; for (const r of runs) for (const [k, part] of String(r.t ?? "").split(/(\s+)/).entries()) if (part) words.push({ ...r, t: part, sp: k % 2 === 1 });
      const out = []; let cur = [], w = 0;
      for (const wd of words) { const f = wd.b ? F.b : F.r, ww = tw(f, wd.t, sz);
        if (wd.t.includes("\n")) { out.push(cur); cur = []; w = 0; continue; }
        if (w + ww > width && cur.length && !wd.sp) { while (cur.length && cur[cur.length - 1].sp) cur.pop(); out.push(cur); cur = []; w = 0; }
        if (!cur.length && wd.sp) continue;
        if (ww > width) { let acc = ""; for (const ch of wd.t) { if (tw(f, acc + ch, sz) > width - w && acc) { cur.push({ ...wd, t: acc, w: tw(f, acc, sz) }); out.push(cur); cur = []; w = 0; acc = ""; } acc += ch; } wd.t = acc; }
        cur.push({ ...wd, w: tw(f, wd.t, sz) }); w += tw(f, wd.t, sz); }
      out.push(cur); return out;
    }
    const api = {
      p(runs, o = {}) { runs = typeof runs === "string" ? [{ t: runs, b: o.b, color: o.color }] : runs; const sz = o.sz || 10, lh = sz * 1.3;
        for (const ln of lines(runs, sz, CW)) { need(lh); y -= lh; let x = M;
          if (o.center) x = M + (CW - ln.reduce((s, r) => s + r.w, 0)) / 2;
          for (const r of ln) { text(x, y + sz * 0.25, r.t, { b: r.b, sz, color: r.color || o.color }); x += r.w; } }
        y -= o.after ?? 4; return api; },
      h(t, sz = 16) { need(sz * 2.2); y -= 4; api.p(t, { b: true, sz, after: 6 }); return api; },
      space(h = 8) { y -= h; return api; },
      hr() { need(8); y -= 4; ops.push(`0.8 0.8 0.8 RG 0.5 w ${M} ${y} m ${W - M} ${y} l S`); y -= 6; return api; },
      // head: [строки], rows: [[ячейки: строка | {v, b}]], widths: доли ширины, right: колонки по правому краю
      table(head, rows, widths, o = {}) {
        const sz = o.sz || 9, pad = 4, ws = widths.map((x) => (x / widths.reduce((s, v) => s + v, 0)) * CW), right = o.right || head.map((_, i) => i > 0);
        const row = (cells, hd) => { const cl = cells.map((c, i) => { const v = c && typeof c === "object" ? c : { v: c }; return { ...v, ln: lines([{ t: String(v.v ?? ""), b: hd || v.b }], sz, ws[i] - 2 * pad) }; });
          const hh = Math.max(...cl.map((c) => c.ln.length)) * sz * 1.25 + 2 * pad;
          if (!ops || y - hh < M + 20) { page(); if (!hd && head) row(head, true); }
          let x = M; if (hd || cells.bg) ops.push(`${hd ? "0.93 0.93 0.93" : rgb(cells.bg)} rg ${M} ${(y - hh).toFixed(2)} ${CW.toFixed(2)} ${hh.toFixed(2)} re f`);
          cl.forEach((c, i) => { let yy = y - pad - sz;
            for (const ln of c.ln) { const lw = ln.reduce((s, r) => s + r.w, 0); let xx = right[i] ? x + ws[i] - pad - lw : x + pad;
              for (const r of ln) { text(xx, yy + 1, r.t, { b: r.b, sz, color: c.color }); xx += r.w; } yy -= sz * 1.25; }
            x += ws[i]; });
          ops.push(`0.75 0.75 0.75 RG 0.4 w ${M} ${(y - hh).toFixed(2)} ${CW.toFixed(2)} ${hh.toFixed(2)} re S`);
          let xl = M; for (const w of ws.slice(0, -1)) { xl += w; ops.push(`${xl.toFixed(2)} ${y.toFixed(2)} m ${xl.toFixed(2)} ${(y - hh).toFixed(2)} l S`); }
          y -= hh; };
        if (head) { need(40); row(head, true); }
        for (const r of rows) row(r, false);
        y -= 10; return api; },
      img(bytes, o = {}) { const inf = jpegInfo(bytes); if (!inf) return api;
        let w = Math.min(o.w || CW, CW), h = (w * inf.h) / inf.w; const maxH = H - 2 * M - 30; if (h > maxH) { h = maxH; w = (h * inf.w) / inf.h; }
        need(h + 6); y -= h; imgs.push({ bytes, ...inf }); ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${M} ${y.toFixed(2)} cm /Im${imgs.length} Do Q`); y -= 8; return api; },
      blob(footer) {
        const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
        const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
        const objs = []; const obj = (body) => { objs.push(body); return objs.length; };
        // шрифты
        const fontObj = (f, name) => {
          const ff = obj({ stream: f.bytes, dict: `/Length1 ${f.bytes.length}` }), sc = 1000 / f.upm;
          const fd = obj(`<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [${f.bbox.map((v) => Math.round(v * sc)).join(" ")}] /ItalicAngle 0 /Ascent ${Math.round(f.asc * sc)} /Descent ${Math.round(f.desc * sc)} /CapHeight ${Math.round(f.asc * sc * 0.7)} /StemV 80 /FontFile2 ${ff} 0 R >>`);
          const used = [...f.used.keys()].sort((a, b) => a - b);
          const wArr = used.map((g) => `${g} [${Math.round(f.adv[g] * sc)}]`).join(" ");
          const cid = obj(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fd} 0 R /DW ${Math.round(f.adv[0] * sc)} /W [${wArr}] /CIDToGIDMap /Identity >>`);
          const u16 = (s) => [...s].map((ch) => { const c = ch.codePointAt(0); return c > 0xffff ? ((0xd800 + ((c - 0x10000) >> 10)).toString(16) + (0xdc00 + ((c - 0x10000) & 0x3ff)).toString(16)) : c.toString(16).padStart(4, "0"); }).join("");
          const chunks = []; for (let i = 0; i < used.length; i += 100) chunks.push(`${Math.min(100, used.length - i)} beginbfchar\n${used.slice(i, i + 100).map((g) => `<${g.toString(16).padStart(4, "0")}> <${u16(f.used.get(g))}>`).join("\n")}\nendbfchar`);
          const tu = obj({ stream: enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n${chunks.join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`) });
          return obj(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`);
        };
        // нижний колонтитул и номера страниц
        if (footer) { gids(F.r, footer); gids(F.r, "0123456789 /"); }
        const fr = fontObj(F.r, "AAAAAA+Carlito"), fb = fontObj(F.b, "AAAAAB+Carlito-Bold");
        const im = imgs.map((x) => obj({ stream: x.bytes, dict: `/Type /XObject /Subtype /Image /Width ${x.w} /Height ${x.h} /ColorSpace /${x.c === 1 ? "DeviceGray" : x.c === 4 ? "DeviceCMYK" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode` }));
        const res = `/Resources << /Font << /F1 ${fr} 0 R /F2 ${fb} 0 R >> /XObject << ${im.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(" ")} >> >>`;
        const pagesId = objs.length + 1 + pages.length * 2; const kids = [];
        pages.forEach((o, i) => { const extra = footer ? [`BT /F1 7.5 Tf 0.6 0.6 0.6 rg ${M} ${M - 18} Td ${hex(F.r, footer)} Tj ET`, `BT /F1 7.5 Tf 0.6 0.6 0.6 rg ${(W - M - tw(F.r, `${i + 1} / ${pages.length}`, 7.5)).toFixed(2)} ${M - 18} Td ${hex(F.r, `${i + 1} / ${pages.length}`)} Tj ET`] : [];
          const cs = obj({ stream: enc.encode([...o, ...extra].join("\n")) });
          kids.push(obj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] ${res} /Contents ${cs} 0 R >>`)); });
        obj(`<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`);
        const cat = obj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
        put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
        objs.forEach((o, i) => { offs.push(len); put(`${i + 1} 0 obj\n`);
          if (typeof o === "string") put(o); else { put(`<< /Length ${o.stream.length}${o.dict ? " " + o.dict : ""} >>\nstream\n`); put(o.stream); put("\nendstream"); }
          put("\nendobj\n"); });
        const xref = len; put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF`);
        return new Blob(parts, { type: "application/pdf" });
      },
    };
    return api;
  }
  return { doc };
})();

export { PDF };
