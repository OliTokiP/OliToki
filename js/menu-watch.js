(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const {mains,boxes,targets,tabId,fields,fold,aliases,prices,included,rank,
    fromToast,candidates,differences,state,match,seed}=WatchModel;
  const boards=["All",...mains,"Drinks & Deals"];
  let deals=false;
  const clone = data => JSON.parse(JSON.stringify(data));
  const money = n => "$" + n.toFixed(2);
  const amount = item => item.price == null ? "Check price" :
    (item.role === "option" ? "+" : "") + money(item.price) + (item.role === "base" ? " base" : "");
  const entries = new Map();
  const history = [];
  let tabs, sections, draft, initial, baseline, key, active = "Bowls", board = 4, drag;
  const current = () => draft[active];
  const note = message => { $("status").textContent = message; };
  function element(tag, text, cls) {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function button(text, action, title) {
    const b = element("button",text);
    b.type = "button";
    b.onclick = action;
    if (title) b.title = b.ariaLabel = title;
    return b;
  }
  function select(b, on) { b.setAttribute("aria-pressed",String(on)); return b; }
  function commit(fn, message) {
    history.push({draft:clone(draft),baseline});
    if (history.length > 40) history.shift();
    fn();
    save(message);
  }
  function save(message) {
    try {
      localStorage.setItem(key,JSON.stringify({draft,baseline}));
      $("saved").textContent = "Saved here · No live changes";
    } catch {
      $("saved").textContent = "Unsaved · Storage unavailable";
    }
    note(message);
    render();
  }
  function draggable(el, payload) {
    el.draggable = true;
    el.ondragstart = event => {
      event.stopPropagation();
      drag = payload;
      event.dataTransfer.setData("text/plain",payload.items?.[0].name || "Move row");
      event.dataTransfer.effectAllowed = payload.items ? "copy" : "move";
    };
    el.ondragend = () => {
      drag = null;
      document.querySelectorAll(".over").forEach(node=>node.classList.remove("over"));
    };
  }
  function target(el, fn, accept = () => true) {
    el.ondragover = e => {
      if (!drag || !accept(drag)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = drag.items ? "copy" : "move";
      el.classList.add("over");
    };
    el.ondragleave = e => {
      if (!el.contains(e.relatedTarget)) el.classList.remove("over");
    };
    el.ondrop = e => {
      if (!drag || !accept(drag)) return;
      e.preventDefault();
      e.stopPropagation();
      document.querySelectorAll(".over").forEach(x=>x.classList.remove("over"));
      const data = drag;
      drag = null;
      fn(data);
    };
  }
  // Offer existing guest-facing labels before adding a second row.
  // A user can always choose to add a separate item.
  function add(items, dest=active, row=null, decisions=null) {
    const list = draft[dest];
    const pending = items.filter(item => !list.some(r=>r.links.includes(item.id)));
    if (!pending.length) return note("Already linked in " + dest + ".");
    if (!row && !decisions) {
      const suggested = new Map();
      const choices = $("suggestions");
      choices.replaceChildren();
      for (const item of pending) {
        const match = list.find(r=>r.cells[0]===aliases[item.name]);
        if (!match || list.some(r=>fold(r.cells[0])===fold(item.name))) continue;
        const label = element("label","Link "+item.name+" to "+match.cells[0]);
        const check = element("input");
        check.type="checkbox";
        check.checked=true;
        label.prepend(check);
        choices.append(label);
        suggested.set(item.id,{match,check});
      }
      if (suggested.size) {
        $("accept").onclick=()=>{
          $("matches").close();
          add(pending,dest,null,suggested);
        };
        $("matches").showModal();
        return;
      }
    }
    active = dest;
    commit(() => {
      for (const item of pending) {
        const suggestion = decisions?.get(item.id);
        let match = row || (suggestion?.check.checked && suggestion.match) || list.find(r=>fold(r.cells[0]) === fold(item.name));
        if (!match) {
          match = fromToast(dest,item);
          list.push(match);
        }
        match.links.push(item.id);
        match.custom=false;
      }
    }, pending.length + " linked in " + dest + ". Existing labels and prices kept.");
    if (!row) $("rows").scrollTop = $("rows").scrollHeight;
  }
  function move(from,to) {
    if (from===to || to<0 || to>=current().length) return;
    commit(()=>current().splice(to,0,current().splice(from,1)[0]),"Draft order updated.");
  }
  function renderCatalog(reset=false) {
    const host = $("catalog"), top = host.scrollTop;
    const opened = new Set([...host.querySelectorAll("details[open]")].map(d=>d.dataset.id));
    host.replaceChildren();
    const query = $("search").value.trim().toLowerCase();
    const dishes=[...entries.values()].filter(item=>item.role==="base");
    let count = 0;
    for (const g of [...sections].sort((a,b)=>rank(active,a.title)-rank(active,b.title))) {
      if (mains.includes(active) && rank(active,g.title)===3) continue;
      const items = g.choices.filter(item => !/^(none|no protein)$/i.test(item.name) &&
        (g.title+" "+item.name).toLowerCase().includes(query));
      if (!items.length) continue;
      const group = element("details");
      group.dataset.id = String(sections.indexOf(g));
      group.open = !!query || (reset ? !rank(active,g.title) && count<2 : opened.has(group.dataset.id));
      const title = element("summary",g.title+" ("+items.length+")");
      title.title = g.paths.join("\n");
      draggable(title,{items});
      group.append(title);
      const controls = element("div",null,"line");
      const path = element("div");
      const dish=dishes.find(item=>g.paths[0].endsWith(" / "+item.name));
      path.append(element("small", (dish?.name || (g.title.endsWith(" · Items")?"Menu items":"Options")) +
        (g.paths.length>1 ? " + "+(g.paths.length-1)+" more" : "")));
      path.title = title.title;
      controls.append(path,button("+ All",()=>add(items),"Add displayed choices in "+g.title));
      group.append(controls);
      for (const item of items) {
        const linked = current().some(r=>r.links.includes(item.id));
        const line = element("div",null,"line");
        const label = element("div",item.name);
        label.append(element("small",item.sizes?.length ? item.sizes.join(" · ") : amount(item)));
        const plus = button(linked?"✓":"+",()=>add([item]),"Add "+item.name+" to "+active);
        plus.disabled = linked;
        line.append(label,plus);
        draggable(line,{items:[item]});
        group.append(line);
      }
      host.append(group);
      count++;
    }
    if (!count) host.append(element("p","No matching choices."));
    $("count").textContent = count+" groups";
    host.scrollTop = reset ? 0 : top;
  }
  const priceInputs=[$("price"),$("price2"),$("price3")];
  const yes = s => /^(1|yes|true|on)$/i.test(s);
  // Keep the original cell strings until a price is deliberately changed.
  function priceEditor(raw) {
    const model=$("model");
    const tiers=[...$("tiers").children];
    const three=raw.length===3;
    const tokens=raw.map(s=>(s || "").trim().match(/^(?:(.{1,24}?)(\s+|\/))?\$?(\d+(?:\.\d{1,2})?)$/));
    const type=t=>!t ? "raw" : t[2]==="/"?"bundle":t[1]?"size":"fixed";
    const kinds=new Set(raw.flatMap((s,i)=>s?[type(tokens[i])]:[]));
    let kind=kinds.size>1?"raw":[...kinds][0] || "fixed";
    if ((kind==="fixed" && raw.slice(1).some(Boolean)) || (!three && kind!=="fixed")) kind="raw";
    let dirty=false;
    model.value=kind;
    $("pricing").hidden=!three;
    function show() {
      const mode=model.value;
      $("tiers").hidden=mode==="fixed" || mode==="raw";
      $("priceHint").textContent=mode==="raw"?"Enter board text exactly as shown.":
        "Prices in cents · type 695 for $6.95 · blank hides price";
      priceInputs.forEach((input,k)=>{
        input.hidden=k>=raw.length || (mode==="fixed" && k>0);
        input.placeholder=mode==="raw"?"Price "+(k+1):"0.00";
        input.inputMode=mode==="raw"?"text":"numeric";
        tiers[k].placeholder=mode==="bundle"?"Pieces":"Size";
        if (mode==="size" && !tiers[k].value) tiers[k].value="SML"[k];
        tiers[k].pattern=mode==="bundle"?"[0-9]{1,3}":".*";
        tiers[k].disabled=$("tiers").hidden;
        tiers[k].required=!tiers[k].disabled && !!input.value;
      });
    }
    priceInputs.forEach((input,k)=>{
      const t=tokens[k];
      input.value=kind==="raw"?raw[k] || "":t?Number(t[3]).toFixed(2):"";
      tiers[k].value=t?.[1] || "";
      tiers[k].oninput=()=>{dirty=true;};
      input.oninput=()=>{
        dirty=true;
        if (model.value!=="raw") {
          const digits=input.value.replace(/\D/g,"").slice(-8);
          input.value=digits?(Number(digits)/100).toFixed(2):"";
        }
        tiers[k].required=!tiers[k].disabled && !!input.value;
      };
    });
    function collect() {
      if (!dirty) return raw;
      return raw.map((_,i)=>{
        const price=priceInputs[i].value.trim();
        if (model.value==="raw") return price;
        if (!price || priceInputs[i].hidden) return "";
        const prefix=model.value==="fixed"?"":tiers[i].value.trim()+(model.value==="bundle"?"/":" ");
        return prefix+"$"+price;
      });
    }
    model.onchange=()=>{
      const next=model.value;
      model.value=kind;
      const prior=collect();
      model.value=next;
      dirty=true;
      tiers.forEach((t,k)=>{
        t.value="";
        if (next==="raw") priceInputs[k].value=prior[k] || "";
        else if (kind==="raw") priceInputs[k].value=prior[k]?.match(/(\d+(?:\.\d{1,2})?)$/)?.[1] || "";
      });
      kind=next;
      show();
    };
    show();
    return collect;
  }
  const fieldLabels={label:"Name",description:"Description",subtitle:"Subtitle",image:"Image",include:"Visibility",fresh:"New"};
  function priceChanges(changes) {
    return Object.keys(changes).filter(key=>key.startsWith("price")).map(key=>Number(key.slice(5)));
  }
  function reference(values) {
    return values.map(v=>v || "blank").join(" or ");
  }
  const upload=WatchTools.uploader();
  function edit(row,i) {
    upload.clear();
    const f=fields(active);
    const links=row.links.slice();
    let custom=row.custom;
    $("remove").hidden=i<0;
    $("editState").textContent=i<0?"Custom":state(active,row,entries);
    $("label").value=row.cells[0];
    $("subtitle").value=row.cells[f.subtitle] || "";
    $("descriptionField").hidden=!f.description;
    $("description").value=row.cells[f.description] || "";
    $("fresh").checked=yes(row.cells[f.fresh]);
    $("include").checked=included(active,row);
    $("image").value=row.cells[f.image] || "";
    $("pictures").replaceChildren(...tabs[tabId(active)].images.map(a=>new Option(a,a)));
    let collect=priceEditor(f.prices.map(col=>row.cells[col] || ""));
    function readFields() {
      const cells=row.cells.slice();
      if (cells[0].trim()!==$("label").value.trim()) cells[0]=$("label").value.trim();
      cells[f.subtitle]=$("subtitle").value;
      if (f.description) cells[f.description]=$("description").value;
      cells[f.fresh]=$("fresh").checked?"1":"0";
      cells[f.include]=$("include").checked?"1":"0";
      cells[f.image]=$("image").value.trim();
      const values=collect();
      f.prices.forEach((col,k)=>cells[col]=values[k]);
      return {cells,links,custom:custom && !links.length,original:row.original};
    }
    function mini() {
      const edited=readFields();
      const changes=i<0 ? {} : differences(active,edited,entries);
      $("editState").textContent=i<0?"Custom":state(active,edited,entries,changes);
      for (const key of Object.keys(fieldLabels)) {
        const marker=$(key+"Marker");
        marker.textContent=changes[key]?"*edited":"";
        const source=links.length && (key==="label" || key==="description")?"Toast":"Original";
        marker.title=changes[key]?source+" · "+reference(changes[key]):"";
        $(key).classList.toggle("overridden",!!changes[key]);
      }
      const originalCopy=$("originalCopy");
      originalCopy.hidden=!changes.description || !links.some(id=>entries.has(id));
      if (!originalCopy.hidden) {
        originalCopy.querySelector("div").textContent=changes.description.map(value=>value || "No Toast description").join("\n");
      }
      const changed=priceChanges(changes);
      $("priceMarker").textContent=changed.length?"*edited":"";
      const comparison=$("priceDifferences");
      comparison.replaceChildren();
      const priced=links.some(id=>entries.has(id) && prices(entries.get(id)).length);
      priceInputs.forEach((input,k)=>{
        const differs=changed.includes(k);
        input.classList.toggle("overridden",differs);
        $("tiers").children[k].classList.toggle("overridden",differs);
        if (!differs) return;
        const actual=edited.cells[f.prices[k]] || "hidden";
        const ref=reference(changes["price"+k]);
        comparison.append(element("small",actual+" · "+(priced?"Toast":"Original")+" "+ref));
      });
      const host=$("mini");
      host.replaceChildren();
      const name=$("image").value.split(/[,;]/)[0].trim();
      const inventory=tabs[tabId(active)];
      if (!upload.pending() && inventory.images.includes(name)) {
        const img=element("img");
        img.alt="";
        img.src=name.endsWith(".menuimg")?TOKI_MENUIMG.resolveDisplayPath(name,inventory.folder):inventory.folder+"/"+encodeURIComponent(name);
        host.append(img);
      }
      const text=element("div",$("label").value+($("subtitle").value?" ("+$("subtitle").value+")":""));
      if ($("fresh").checked) text.append(element("b","New","badge"));
      text.append(element("small",collect().filter(Boolean).join(" | ")));
      if (f.description && yes(draft.settings[active][6])) text.append(element("small",$("description").value));
      host.append(text);
    }
    $("edit").querySelector("form").oninput=mini;
    $("edit").querySelector("form").onchange=mini;
    mini();
    function sources() {
      const host=$("sources");
      $("sourcePanel").hidden=i<0;
      const suggestions=custom || links.length ? [] : candidates(active,row,entries)
        .filter(item=>!current().some(r=>r!==row && r.links.includes(item.id)));
      $("sourceSummary").textContent=links.length ? "Toast · "+(entries.get(links[0])?.name || "Missing source")+
        (links.length>1?" + "+(links.length-1):"") : suggestions.length?"Confirm a Toast match":"Custom · No Toast link";
      $("sourcePanel").open=!!suggestions.length;
      host.replaceChildren();
      if (!links.length && !suggestions.length) host.append(element("small","Drag a Toast choice onto this row to link it without replacing the display details."));
      function source(item) {
        const line=element("p",item ? item.name+" · "+(item.sizes?.join(" / ") || amount(item)) : "Missing from Toast");
        if (item) line.append(element("small",item.group+" · "+item.paths.join(" · ")));
        host.append(line);
        return line;
      }
      for (const item of suggestions) {
        source(item).append(button("Link and keep label",()=>{links.push(item.id);sources();mini();}));
      }
      if (suggestions.length) host.append(button("Keep custom",()=>{custom=true;sources();mini();}));
      for (const id of links) {
        const item=entries.get(id);
        const line=source(item);
        line.append(button("Unlink",()=>{links.splice(links.indexOf(id),1);custom=!links.length;sources();mini();}));
        if (!item) continue;
        line.append(button("Use Toast name",()=>{$("label").value=item.name;mini();}));
        if (item.price!=null) line.append(button("Use Toast price",()=>{
          collect=priceEditor(f.prices.map((_,k)=>prices(item)[k] || ""));mini();
        }));
        if (f.description && item.description!=null) line.append(button("Use Toast description",()=>{$("description").value=item.description;mini();}));
      }
    }
    sources();
    $("remove").onclick=()=>{
      $("edit").close();
      commit(()=>current().splice(i,1),"Removed from draft.");
    };
    const form=$("edit").querySelector("form");
    $("edit").oncancel=e=>{if (form.inert) e.preventDefault();};
    form.onsubmit=async e=>{
      e.preventDefault();
      if (!$("label").value.trim() || form.inert) return;
      let savedPhoto="";
      if (upload.pending()) {
        form.inert=true;
        $("photoStatus").textContent="Saving local image…";
        try {
          const result=await upload.save(tabId(active),$("label").value.trim());
          tabs[tabId(active)].images.push(result.filename);
          $("image").value=result.filename;
          savedPhoto="Image saved in "+result.folder+".";
        } catch (error) {
          $("photoStatus").textContent=error.message;
          $("photoStatus").scrollIntoView({block:"center"});
          return;
        } finally { form.inert=false; }
      }
      $("edit").close();
      commit(()=>{
        Object.assign(row,readFields());
        if (i<0) current().push(row);
      },savedPhoto || "Draft updated.");
      if (i<0) $("rows").scrollTop=$("rows").scrollHeight;
    };
    $("originalCopy").open=false;
    $("edit").showModal();
    $("edit").scrollTop=0;
  }

  $("custom").onclick=()=>{
    const row=fromToast(active,{name:""});
    const f=fields(active);
    row.cells[f.fresh]="1";
    row.cells[f.include]="0";
    row.custom=true;
    edit(row,-1);
  };
  function renderEditor(reset=false) {
    function tab(name,isDeals=false) {
      const dest=isDeals?"Drinks":name;
      const b=select(button(name,()=>{
        active=dest;
        deals=isDeals;
        $("search").value="";
        $("rows").scrollTop=0;
        note(isDeals?"Board 4 shares the Drinks submenu. Edit slides in Announcements.":
          mains.includes(name)?"Drag dishes from Toast or edit a board row.":"Best fit may rearrange items. My order follows this list.");
        renderEditor(true);
      }),active===dest && deals===isDeals);
      target(b,d=>{deals=isDeals;add(d.items,dest);},d=>!!d.items);
      return b;
    }
    $("mainTabs").replaceChildren(element("strong","Boards"),...mains.map(n=>tab(n)),tab("Drinks & Deals",true));
    $("tabs").replaceChildren(element("strong","Submenus"),...boxes.map(n=>tab(n)));
    $("deals").hidden=!deals;
    renderCatalog(reset);
    const f=fields(active);
    $("heading").textContent=active+" · "+current().filter(r=>included(active,r)).length;
    const host=$("rows"), top=host.scrollTop;
    host.replaceChildren();
    const priceRows=[];
    current().forEach((row,i)=>{
      const line=element("div",null,"line");
      const label=button(row.cells[0],()=>edit(row,i));
      label.className="name";
      const changes=differences(active,row,entries);
      const info=state(active,row,entries,changes);
      if (yes(row.cells[f.fresh])) label.append(element("b","New","badge"));
      if (!included(active,row)) {
        label.append(element("b","Hidden","hideBadge"));
        line.classList.add("excluded");
      }
      const changed=priceChanges(changes);
      const amounts=element("small",null,"rowPrices");
      f.prices.forEach((col,k)=>{
        const differs=changed.includes(k);
        if (!row.cells[col] && !differs) return;
        if (amounts.childNodes.length) amounts.append(" / ");
        amounts.append(element("span",row.cells[col] || "Hidden",differs?"priceOverride":""));
      });
      if (amounts.childNodes.length) label.append(amounts);
      if (changed.length) {
        const priced=row.links.some(id=>entries.has(id) && prices(entries.get(id)).length);
        const refs=changed.flatMap(k=>changes["price"+k]).filter(Boolean);
        const source=priced?"Toast":"Original";
        const comparison=refs.length ? source+" "+[...new Set(refs)].join(" / ") : "Extra price";
        label.append(element("small","Price *edited · "+comparison,"priceNote"));
        priceRows.push(label);
      }
      const edits=Object.keys(fieldLabels).filter(key=>changes[key]).map(key=>fieldLabels[key]);
      const status=element("small",info,info==="Linked"?"linked":info.includes("edited")?"edited":info==="Custom"?"":"warning");
      if (edits.length) status.append(element("span"," · "+edits.join(", "),"editedFields"));
      label.append(status);
      const up=button("↑",()=>move(i,i-1),"Move "+row.cells[0]+" up");
      const down=button("↓",()=>move(i,i+1),"Move "+row.cells[0]+" down");
      up.disabled=!i;
      down.disabled=i===current().length-1;
      line.append(label,up,down);
      draggable(line,{index:i});
      target(line,d=>d.items?add(d.items,active,row):move(d.index,i),d=>!d.items || d.items.length===1);
      host.append(line);
    });
    host.scrollTop=top;
    const find=$("findPrice");
    find.hidden=!priceRows.length;
    find.textContent=priceRows.length+" price"+(priceRows.length===1?"":"s")+"* ↓";
    find.title="Jump to the next edited price";
    find.setAttribute("aria-label",priceRows.length+" items with edited prices. Jump to next.");
    $("drop").textContent=priceRows.length?"Drop to add":"Drop here to add";
    let next=0;
    find.onclick=()=>{
      const label=priceRows[next++ % priceRows.length];
      label.scrollIntoView({block:"nearest"});
      label.focus({preventScroll:true});
    };
    renderSample();
  }

  function control(host,title,values,i,options) {
    const label=element("label",title);
    const input=element(options?"select":i===2 && host.tagName==="FIELDSET"?"textarea":"input");
    if (options) for (const [name,value] of options) input.add(new Option(name,value));
    input.value=values[i] || "";
    input.oninput=()=>values[i]=input.value;
    label.append(input);
    host.append(label);
  }
  $("settings").onclick=()=>{
    const values=draft.settings[active].slice();
    const host=$("options");
    host.replaceChildren();
    $("layoutTitle").textContent=active+" layout";
    const flags=[["Yes","1"],["No","0"]];
    const motion=[["Ken Burns","ken burns"],["Slideshow","slideshow"],["Encore","encore"]];
    if (mains.includes(active)) {
      control(host,"Menu title",values,0);
      control(host,"Family portrait",values,1,flags);
      control(host,"Presentation",values,2,motion);
      control(host,"Show descriptions",values,6,flags);
      control(host,"Columns",values,7,[["Automatic","Auto"],["One","1"],["Two","2"],["Three","3"]]);
      host.append(element("p","Choose footer boxes in List preview."));
    } else {
      control(host,"Box subtitle",values,1);
      control(host,"Priority · 1 appears first",values,5,[1,2,3,4].map(n=>[n,String(n)]));
      control(host,"Include in presentation",values,6,flags);
      control(host,"Family portrait",values,7,flags);
      control(host,"Presentation",values,8,motion);
    }
    $("layout").querySelector("form").onsubmit=e=>{
      e.preventDefault();
      $("layout").close();
      commit(()=>draft.settings[active]=values,"Layout updated in draft.");
    };
    $("layout").showModal();
  };
  $("cancelLayout").onclick=()=>$("layout").close();
  $("messages").onclick=()=>{
    const data=clone(draft.announcements);
    function draw() {
      $("slides").replaceChildren();
      data.forEach((row,i)=>{
        const host=element("fieldset");
        host.append(element("legend","Slide "+(i+1)));
        ["Title","Subtitle","Message · Markdown","Box color","Seconds"].forEach((label,j)=>control(host,label,row,j));
        host.append(button("Remove slide",()=>{data.splice(i,1);draw();}));
        $("slides").append(host);
      });
    }
    draw();
    $("addSlide").onclick=()=>{data.push([]);draw();$("slides").lastElementChild.scrollIntoView();};
    $("ann").querySelector("form").onsubmit=e=>{
      e.preventDefault();
      if (!data.some(row=>row[2]?.trim())) return $("slides").prepend(element("p","Keep at least one message.","warning"));
      $("ann").close();
      commit(()=>draft.announcements=data,"Updated Board 4 announcements.");
    };
    $("ann").showModal();
  };
  $("cancelSlides").onclick=()=>$("ann").close();

  const formatResize=new ResizeObserver(changes=>{
    for (const {target} of changes) WatchFormat.scale(target);
  });
  function showList(host,number,boxName,info) {
    host.replaceChildren();
    host.scrollTop=0;
    if (boxName) WatchFormat.box(host,draft,boxName,number,info);
    else WatchFormat.main(host,draft,mains[number-1],draft.footers[number-1].length>0);
    WatchFormat.scale(host);
    formatResize.observe(host);
  }
  const cropBoard={};
  $("boxTitle").onchange=()=>{cropBoard[active]=Number($("boxTitle").value);renderSample();};
  function renderSample() {
    formatResize.disconnect();
    const main=mains.includes(active) || deals;
    $("inlineList").hidden=!main;
    $("boxPreview").hidden=main;
    if (main) {
      showList($("listSample"),deals?4:mains.indexOf(active)+1,deals?"Drinks":null);
      return;
    }
    const settings=draft.settings[active];
    $("packing").value=yes(settings[3])?"columns":draft.ordered[active]?"ordered":"best";
    $("alignment").value=settings[4] || "Center";
    const choices=draft.footers.flatMap((names,i)=>names.includes(active)?[i+1]:[]);
    if (active==="Drinks") choices.unshift(4);
    if (!choices.length) choices.push(0);
    const number=choices.includes(cropBoard[active]) ? cropBoard[active] : choices[0];
    $("boxTitle").replaceChildren(...choices.map(n=>new Option(n===4?"Drinks":n?boards[n]:"Unplaced",n)));
    $("boxTitle").value=String(number);
    $("boxTitle").disabled=choices.length===1;
    $("boxInfo").textContent="";
    showList($("crop"),number,active,$("boxInfo"));
  }
  $("packing").onchange=()=>commit(()=>{
    const mode=$("packing").value;
    draft.ordered[active]=mode==="ordered";
    draft.settings[active][3]=mode==="columns"?"Yes":"No";
  },"Best fit reorders for space. My order preserves the list.");
  $("alignment").onchange=()=>commit(()=>draft.settings[active][4]=$("alignment").value,"Updated text alignment.");
  function renderPreview() {
    $("boardTabs").replaceChildren(...boards.map((title,i)=>select(button(title,()=>{
      board=i;
      note("Previewing "+(board?boards[i]:"all lists")+" · Draft only");
      render();
    }),board===i)));
    const names = draft.footers[board-1];
    const footer = $("footers");
    footer.replaceChildren();
    if (names) {
      footer.append("Footer · up to 3");
      for (const name of boxes) {
        const on = names.includes(name);
        const b = select(button(name,()=>commit(()=>{
          if (on) names.splice(names.indexOf(name),1);
          else names.push(name);
        },"Draft footer updated.")),on);
        b.disabled = !on && names.length>=3;
        footer.append(b);
      }
    } else footer.textContent = board ? "Drinks box · Board 4" : "Select a food board to change its footer boxes.";
    const screen = $("screen");
    screen.classList.toggle("wall",!board);
    for (const i of board ? [board] : [1,2,3,4]) {
      const card=element("section",null,"listCard");
      const sample=element("div",null,"formatHost");
      card.append(element("h2",boards[i]),sample);
      screen.append(card);
      showList(sample,i,i===4?"Drinks":null);
      const names=WatchFormat.placement(draft,i);
      if (names.length) {
        const strip=element("div",null,"formatStrip");
        if (names.length===2) strip.style.gridTemplateColumns="768fr 299fr";
        card.append(strip);
        for (const name of names) {
          const part=element("div");
          const box=element("div",null,"formatHost");
          part.append(element("strong",name),box);
          strip.append(part);
          showList(box,i,name);
        }
      }
    }
  }
  function render(reset=false) {
    $("undo").disabled = !history.length;
    formatResize.disconnect();
    $("screen").replaceChildren();
    if ($("editor").hidden) renderPreview();
    else renderEditor(reset);
  }
  function mode(preview) {
    $("settings").hidden=preview;
    $("editor").hidden = preview;
    $("boards").hidden = !preview;
    select($("preview"),preview);
    select($("build"),!preview);
    if (preview) {
      const index = draft.footers.findIndex(a=>a.includes(active));
      board = deals?4:mains.includes(active)?mains.indexOf(active)+1:Number($("boxTitle").value) || index+1;
      note(board ? "Previewing "+active+" in the draft." : active+" is unplaced. Select a food board to add it.");
    } else note("Edit the draft here. Live boards stay unchanged.");
    render();
  }
  async function load(refreshSources=false) {
    $("refresh").disabled = true;
    try {
      const res = await fetch("/api/dash/draft",{headers:{"X-Toki-Dash":"1"},cache:"no-store"});
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Open in local Dash.");
      const scope=JSON.stringify(data.scope);
      if (refreshSources && draft && key!=="menu-watch.v2."+scope) {
        note("The menu or workbook changed. Reload before opening this notification.");
        return false;
      }
      entries.clear();
      tabs=data.tabs;
      sections=data.sections;
      for (const g of sections) {
        for (const item of g.choices) {
          const prior=entries.get(item.id);
          if (prior) {
            prior.paths=[...new Set([...prior.paths,...g.paths])];
            prior.groups.push(g.title);
          } else entries.set(item.id,{...item,group:g.title,groups:[g.title],paths:g.paths});
        }
      }
      if (refreshSources && draft) return true;
      if (key && key!=="menu-watch.v2."+scope) history.length=0;
      key="menu-watch.v2."+scope;
      initial=seed(tabs,entries);
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      baseline=saved?.baseline || initial;
      draft=saved?.draft || clone(initial);
      if (!saved) {
        const old=JSON.parse(localStorage.getItem("menu-watch.v1."+scope) || "null");
        if (old?.draft) {
          for (const name of boxes) {
            const previous=old.draft[name];
            const hidden=draft[name].filter(r=>!included(name,r));
            draft[name]=previous.map(r=>({...r,original:r.cells.slice()})).concat(hidden);
            match(name,draft[name],entries);
          }
          draft.footers=old.draft.footers;
        }
      }
      $("saved").textContent = saved ? "Restored here · No live changes" : "No live changes";
      note(saved && JSON.stringify(initial)!==JSON.stringify(saved.baseline)
        ? "Boards changed since this draft started. Reset to use current rows."
        : targets.flatMap(name=>draft[name]).filter(r=>r.links.length).length+
          " linked · Select a suggested match to confirm it.");
      document.querySelector("main").hidden=false;
      render(true);
      return true;
    } catch (error) {
      note((refreshSources ? "Could not refresh Toast. " : "Draft unavailable. ")+error.message);
      return false;
    } finally { $("refresh").disabled=false; }
  }
  if (new URLSearchParams(location.search).has("dash")) $("back").hidden=true;
  WatchTools.notifications(async event=>{
    if (!await load(true)) return;
    const source=event.source ? entries.get(event.source) : null;
    const title=source?.name || event.name;
    const dest=targets.find(name=>draft[name].some(r=>r.links.some(id=>{
      const item=entries.get(id);
      return source ? id===event.source : item?.name===event.name && item.groups.includes(event.group);
    }))) || targets.find(name=>rank(name,event.group)<2) ||
      (event.group.endsWith(" · Items")?"Munchies":"Sauces");
    active=dest;
    deals=false;
    $("search").value=title;
    mode(false);
    renderEditor(true);
    note("Toast · "+event.group+" · "+event.name);
  });
  $("refresh").onclick=()=>location.reload();
  $("build").onclick=()=>mode(false);
  $("enlarge").onclick=()=>mode(true);
  $("preview").onclick=()=>mode(true);
  $("search").oninput=()=>renderCatalog(true);
  $("reset").onclick=()=>$("confirm").showModal();
  $("decline").onclick=()=>$("matches").close();
  $("keep").onclick=()=>$("confirm").close();
  $("restore").onclick=()=>{
    $("confirm").close();
    commit(()=>{draft=clone(initial);baseline=initial;},"Reset to loaded board rows.");
  };
  $("undo").onclick=()=>{({draft,baseline}=history.pop());save("Last change undone.");};
  $("cancel").onclick=()=>$("edit").close();
  target(document.querySelector(".target"),d=>add(d.items),d=>!!d.items);
  load();
})();
