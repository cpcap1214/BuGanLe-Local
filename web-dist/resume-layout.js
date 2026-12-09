export function sectionOrder(document) {
  const defaults = ['contact', 'summary', ...document.resume.entries.map(e => e.section), 'Experience', 'Projects', 'Education', 'skills'];
  const allowed = new Set(defaults);
  return [...new Set([...(document.section_order || []), ...defaults])].filter(id => allowed.has(id));
}

/** Single document builder and paginator used by the editor and Chromium PDF export. */
export function renderResume(root, document) {
  const r = document.resume;
  const classic = ['classic', 'engineeringclassic', 'moderncv'].includes(document.theme);
  const el = (tag, text, cls) => {
    const node = root.ownerDocument.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const chunks = [];
  const chunk = (id, label, keep = false, cls = '') => {
    const node = el('div', undefined, `paper-chunk ${cls}`);
    node.dataset.paperId = id;
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.setAttribute('aria-label', `編輯 ${label}`);
    chunks.push({ node, keep });
    return node;
  };
  const heading = (title, id, label) =>
    chunk(id, label, true).append(el('h2', title));
  const header = chunk('contact', '履歷開頭', true, 'live-paper-header');
  header.append(el('h1', r.name || 'Your name'));
  const contacts = el('div', undefined, 'live-paper-contacts');
  const contactItems = [
    [r.location, null],
    [r.email, r.email ? `mailto:${r.email}` : null],
    [r.phone, r.phone ? `tel:${r.phone}` : null],
    [
      r.website?.replace(/^https?:\/\//, '').replace(/\/$/, ''),
      (r.website || '').startsWith('https://') ? r.website : null,
    ],
  ].filter(([text]) => text);
  contactItems.forEach(([text, href], i) => {
    if (i)
      contacts.append(el('span', classic ? '·' : '|', 'live-paper-separator'));
    const item = el(href ? 'a' : 'span', text, 'live-paper-contact');
    if (href) item.setAttribute('href', href);
    contacts.append(item);
  });
  header.append(contacts);
  const paragraph = (text, id, label) => {
    // Paragraphs and bullets are independent flow blocks, allowing long entries to continue.
    const node = chunk(id, label);
    node.append(el('p', text));
  };
  if (r.summary) {
    heading('Profile', 'summary', '個人簡介');
    paragraph(r.summary, 'summary', '個人簡介');
  }
  const groups = [
    ...new Set(r.entries.filter((e) => e.included).map((e) => e.section)),
  ];
  for (const group of groups) {
    const entries = r.entries.filter((e) => e.included && e.section === group);
    heading(group, `entry:${entries[0].id}`, group);
    for (const e of entries) {
      const id = `entry:${e.id}`,
        label = e.title || '經歷';
      const start = chunk(
        id,
        label,
        Boolean(e.organization || e.bullets.some((b) => b.text)),
      );
      const row = el('div', undefined, 'live-paper-entry-heading');
      const main = el('div', undefined, 'live-paper-entry-main');
      const details = el('div', undefined, 'live-paper-entry-details');
      // RenderCV v2.8 entry templates. Keep every user field literal; the
      // single degree/title field is not heuristically split or rewritten.
      const education = e.section === 'Education';
      const organizationFirst = e.section === 'Experience';
      if (education) {
        main.append(el('strong', e.organization || e.title || 'Untitled'));
      } else if (organizationFirst && e.organization) {
        main.append(el('strong', e.organization));
        if (e.title) main.append(el('div', e.title, 'live-paper-role'));
      } else {
        main.append(el('strong', e.title || e.organization || 'Untitled'));
        if (e.section === 'Experience' && e.organization && e.title)
          main.append(el('span', `, ${e.organization}`));
      }
      if (e.location && !education) {
        if (classic || e.section === 'Experience') details.append(el('div', e.location));
        else
          main.append(
            el(
              e.section === 'Projects' ? 'strong' : 'span',
              ` – ${e.location}`,
            ),
          );
      }
      if (e.date) details.append(el('div', e.date, 'live-paper-date'));
      if (!details.hasChildNodes()) row.classList.add('no-details');
      row.append(main, details);
      start.append(row);
      if (education) {
        const degree = e.organization ? e.title : '';
        const secondRow = [degree, e.location].filter(Boolean).join(' – ');
        if (secondRow)
          start.append(
            el('p', secondRow, 'live-paper-summary live-paper-degree'),
          );
      } else if (e.section === 'Projects' && e.organization)
        start.append(el('p', e.organization, 'live-paper-summary'));
      start.classList.add('paper-entry-start');
      for (const b of e.bullets.filter((b) => b.text)) {
        const node = chunk(id, label, false, 'paper-bullet');
        const list = el('ul');
        list.append(el('li', b.text));
        node.append(list);
      }
      chunks[chunks.length - 1].node.classList.add('paper-end');
    }
  }
  if (r.skills) {
    heading('Skills', 'skills', '技能');
    paragraph(r.skills, 'skills', '技能');
  }
  const order = sectionOrder(document);
  const sectionFor = (id) => id.startsWith('entry:')
    ? r.entries.find(e => e.id === id.slice(6))?.section : id;
  chunks.sort((a, b) => order.indexOf(sectionFor(a.node.dataset.paperId)) - order.indexOf(sectionFor(b.node.dataset.paperId)));
  root.replaceChildren();
  root.className = 'resume-pages';
  let page, body;
  const newPage = () => {
    page = el('article', undefined, `live-paper ${document.theme}`);
    const alignment = document.layout?.header_alignment || (document.theme === 'moderncv' ? 'left' : 'center');
    page.dataset.headerAlignment = ['left', 'center', 'right'].includes(alignment) ? alignment : 'center';
    const margins = { narrow: '12mm', normal: '17.78mm', wide: '24mm' };
    page.style.setProperty('--paper-margin', margins[document.layout?.margins] || margins.normal);
    body = el('div', undefined, 'live-paper-body');
    page.append(body);
    root.append(page);
    page.setAttribute('aria-label', `履歷第 ${root.children.length} 頁`);
  };
  newPage();
  const fits = () => body.scrollHeight <= body.clientHeight + 1;
  for (let i = 0; i < chunks.length; i++) {
    const { node, keep } = chunks[i];
    const hadContent = body.children.length > 0;
    body.append(node);
    // Keep section headers and entry headings with their first following block.
    const probes = [];
    if (keep) {
      let j = i;
      while (chunks[j]?.keep && chunks[j + 1]) {
        const probe = chunks[++j].node.cloneNode(true);
        body.append(probe);
        probes.push(probe);
      }
    }
    const overflow = !fits();
    probes.forEach((p) => p.remove());
    if (overflow && hadContent) {
      node.remove();
      newPage();
      body.append(node);
    }
    // Very long single paragraphs/bullets split at words instead of clipping.
    if (!fits()) {
      const target = node.querySelector('li, p');
      if (!target || node.querySelector('h1')) continue;
      const words = Array.from(
        new Intl.Segmenter(undefined, { granularity: 'word' }).segment(
          target.textContent,
        ),
        (part) => part.segment,
      );
      let offset = 0;
      node.remove();
      while (offset < words.length) {
        const fragment = node.cloneNode(true);
        const text = fragment.querySelector('li, p');
        body.append(fragment);
        let lo = 1,
          hi = words.length - offset,
          best = 0;
        while (lo <= hi) {
          const mid = Math.floor((lo + hi) / 2);
          text.textContent = words.slice(offset, offset + mid).join('');
          if (fits()) {
            best = mid;
            lo = mid + 1;
          } else hi = mid - 1;
        }
        if (!best && body.children.length > 1) {
          fragment.remove();
          newPage();
          continue;
        }
        if (!best && Array.from(words[offset]).length > 1) {
          // A long URL/identifier may itself exceed a page. Split that token
          // without dropping characters or changing text extraction.
          words.splice(
            offset,
            1,
            ...Array.from(
              new Intl.Segmenter(undefined, {
                granularity: 'grapheme',
              }).segment(words[offset]),
              (part) => part.segment,
            ),
          );
          fragment.remove();
          continue;
        }
        best = Math.max(best, 1);
        text.textContent = words.slice(offset, offset + best).join('');
        offset += best;
        if (offset < words.length) newPage();
      }
    }
  }
  return root.children.length;
}
