// Inventory cells stay in board order so the preview uses the same parsers as the TVs.
const WatchModel = (() => {
  const mains = ["Bowls","Handhelds","Munchies"];
  const boxes = ["Drinks","Sauces","Proteins","Veggies"];
  const targets = [...mains,...boxes];
  const fields = name => mains.includes(name)
    ? {prices:[1,2,3],subtitle:4,description:5,fresh:6,image:7,include:8}
    : {prices:[2],subtitle:1,fresh:3,image:4,include:5};
  const tabId = name => mains.includes(name) ? "board"+(1+mains.indexOf(name)) : name.toLowerCase();
  const related = {
    Bowls:/bowls|salads/i, Handhelds:/handhelds/i,
    Munchies:/munchies|fries, tots|crispy chicken or tofu/i,
    Drinks:/canned soda|asian \/ other drinks|beverages/i,
    Sauces:/sauce|add-ons/i, Proteins:/protein|add-ons/i, Veggies:/veggie|add-ons/i
  };
  const aliases = {
    "Soy Drink":"Soy Milk", "Carbonated Ramune Drink":"Ramune",
    "Korean Chipotle Pulled Pork":"Chipotle Pulled Pork", "+Fried Egg":"Fried Egg",
    "Ranch Dressing":"Ranch", "Spicy Toki (most popular)":"Spicy Toki",
    "Spicy Cola (new!)":"Spicy Cola Sauce", "Lettuce (iceberg)":"Lettuce",
    "Fresh Broccoli | Steamed & Seasoned":"Fresh Broccoli",
    "Kalifornia Burrito":"OliToki Kalifornia Burrito",
    "Aloha Spam(4) & Egg Bowl":"Aloha Spam and Egg Bowl",
    "Exxtra Chicken or Tofu Bowl":"Exxtra Chicken or Tofu Veggie Bowl",
    "DESSERT: Mini MoChurros":"Mini MoChurros",
    "Large Bulgogi & Cheese Spring Roll (1)":"Bulgogi Beef & Cheese Spring Rolls",
    "Loaded Fusion Fries":"Loaded Pulled Pork Fusion Fries",
    "Extra Creamy Sesame (gluten free)":"GF Creamy Sesame",
    "Creamy Sesame Dressing (gluten free)":"GF Creamy Sesame",
    "+Guacamole (light ramen seasoning)":"Guac", "Crispy Corn (seasoned)":"Crispy Corn"
  };
  const fold = s => s.toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]/g,"");
  const prices = item => item.sizes?.length ? item.sizes :
    item.price == null ? [] : ["$"+item.price.toFixed(2)];
  function displayPrice(value) {
    const token=value.trim().match(/^(?:(.+?\s+|\d+\/))?\$?(\d+(?:\.\d+)?)$/);
    return token ? (token[1] || "").trim().toLowerCase()+"|"+Number(token[2]).toFixed(2) : value.trim();
  }
  const included = (name,row) => !/^(0|false|no)$/i.test(row.cells[fields(name).include]);
  function rank(name,title) {
    if (mains.includes(name) && !title.endsWith(" · Items")) return 3;
    if (!related[name].test(title)) return 2;
    return !mains.includes(name) && /Items$|^Add-Ons$/.test(title) ? 1 : 0;
  }
  function fromToast(name,item) {
    const f=fields(name);
    const cells=Array(f.include+1).fill("");
    cells[0]=item.name;
    cells[f.include]="1";
    cells[f.fresh]="0";
    if (f.description) cells[f.description]=item.description || "";
    if (f.description || (name==="Proteins" && item.price>0)) {
      f.prices.forEach((col,i)=>cells[col]=prices(item)[i] || "");
    }
    return {cells,original:cells.slice(),links:[]};
  }
  function candidates(name,row,catalog) {
    const label=fold(row.cells[0]);
    return [...catalog.values()].filter(item=>(item.groups || [item.group]).some(group=>rank(name,group)<2) &&
      (fold(item.name)===label || fold(aliases[item.name] || "")===label));
  }
  function match(name,rows,catalog) {
    const taken=new Set(rows.flatMap(r=>r.links));
    for (const row of rows) {
      if (row.links.length || row.custom) continue;
      const matches=candidates(name,row,catalog).filter(item=>!taken.has(item.id));
      const exact=matches.filter(item=>fold(item.name)===fold(row.cells[0]));
      if (exact.length===1 && rows.filter(r=>fold(r.cells[0])===fold(row.cells[0])).length===1) {
        row.links.push(exact[0].id);
        taken.add(exact[0].id);
      }
    }
  }
  // Compare Toast-owned fields to the current source, even on the first
  // import. Presentation-only controls use the original board as baseline.
  function differences(name,row,catalog) {
    const f=fields(name);
    const {cells,original,links}=row;
    const sources=links.map(id=>catalog.get(id)).filter(Boolean);
    const changes={};
    const text=v=>String(v ?? "").replace(/\r\n?/g,"\n").trim();
    function compare(key,index,values,normalize=text) {
      const refs=[...new Set(values)];
      if (refs.length && !refs.some(v=>normalize(v)===normalize(cells[index] || ""))) {
        changes[key]=refs;
      }
    }
    for (const key of ["subtitle","image","fresh","include"]) {
      const i=f[key];
      const flag=key==="fresh" || key==="include";
      const fallback=key==="include"?"1":"0";
      compare(key,i,[original[i] || (flag?fallback:"")],flag?v=>/^(1|yes|true|on)$/i.test(v || fallback):text);
    }
    compare("label",0,sources.length?sources.map(item=>item.name):[original[0]]);
    if (f.description) {
      compare("description",f.description,sources.length?sources.map(item=>item.description || ""):[original[f.description]]);
    }
    const known=sources.map(prices).filter(list=>list.length);
    // Unpriced footer lists hide option amounts by design.
    if (f.description || cells[f.prices[0]] || original[f.prices[0]]) {
      f.prices.forEach((col,i)=>{
        const refs=known.length?known.map(list=>list[i] || ""):[original[col] || ""];
        compare("price"+i,col,refs,displayPrice);
      });
    }
    return changes;
  }
  function state(name,row,catalog,changes=differences(name,row,catalog)) {
    const changed=Object.keys(changes).length>0;
    if (!row.links.length) {
      if (!row.custom && candidates(name,row,catalog).length) return "Suggested match";
      return changed ? "Custom (edited)" : "Custom";
    }
    if (row.links.some(id=>!catalog.has(id))) return "Source missing";
    return changed ? "Linked (edited)" : "Linked";
  }
  function seed(tabs,catalog) {
    const data={settings:{},ordered:{},footers:[],announcements:tabs.announcements.rows.slice(tabs.announcements.start).map(row=>row.slice())};
    for (const name of targets) {
      const tab=tabs[tabId(name)];
      data.settings[name]=tab.rows[2].slice();
      data[name]=tab.rows.slice(tab.start).filter(c=>c[0]?.trim())
        .map(cells=>({cells:cells.slice(),original:cells.slice(),links:[]}));
      match(name,data[name],catalog);
      if (mains.includes(name)) data.footers.push((tab.rows[2][3] || "").split(",").map(s=>s.trim()).filter(Boolean));
    }
    return data;
  }
  function previewRows(tabs,draft) {
    const rows={};
    for (const name of [...targets,"announcements"]) {
      const tab=tabs[tabId(name)];
      const list=name==="announcements" ? draft.announcements : draft[name].map(row=>row.cells);
      rows[tab.gid]=tab.rows.slice(0,tab.start).concat(list).map(cells=>cells.slice());
      if (name!=="announcements") rows[tab.gid][2]=draft.settings[name].slice();
      if (mains.includes(name)) rows[tab.gid][2][3]=draft.footers[mains.indexOf(name)].join(", ");
    }
    return rows;
  }
  return {mains,boxes,targets,fields,tabId,aliases,fold,prices,included,rank,fromToast,candidates,match,differences,state,seed,previewRows};
})();
if (typeof module!=="undefined") module.exports=WatchModel;
