// Static typesetting only. Work at menu-panel dimensions and scale the result
// to the available editor width. No board runtime, theme or remote assets.
const WatchFormat = (() => {
  const {fields,included} = WatchModel;
  const pack = window.TOKI_BOX_PACK;
  function node(cls,text) {
    const el=document.createElement("div");
    el.className=cls;
    if (text!=null) el.textContent=text;
    return el;
  }
  function flag(value) { return /^(1|yes|true|on)$/i.test(value); }
  function fit(body,low,high) {
    while (high-low>0.25) {
      const size=(high+low)/2;
      body.style.fontSize=size+"px";
      if (body.scrollWidth<=body.clientWidth+1 && body.scrollHeight<=body.clientHeight+1) low=size;
      else high=size;
    }
    body.style.fontSize=low+"px";
    return low;
  }
  function grid(body,count,cols) {
    body.style.gridTemplateColumns="repeat("+cols+",minmax(0,1fr))";
    body.style.gridTemplateRows="repeat("+Math.ceil(count/cols)+",max-content)";
  }
  function panel(host,width,height) {
    const paper=node("formatPaper");
    const stage=node("formatStage");
    stage.style.width=width+"px";
    stage.style.height=height+"px";
    paper.append(stage);
    host.append(paper);
    return stage;
  }
  function scale(host) {
    const paper=host.querySelector(".formatPaper");
    if (!paper) return;
    const stage=paper.firstElementChild;
    const readable=host.id==="listSample" && stage.classList.contains("formatList");
    const ratio=readable
      ? Math.min((host.clientWidth-4)/stage.offsetWidth,19/parseFloat(stage.style.fontSize))
      : Math.min(host.clientWidth/stage.offsetWidth,host.clientHeight/stage.offsetHeight);
    paper.style.width=stage.offsetWidth*ratio+"px";
    paper.style.height=stage.offsetHeight*ratio+"px";
    stage.style.transform="scale("+ratio+")";
  }
  function main(host,draft,name,hasFooter) {
    const rows=draft[name].filter(row=>included(name,row));
    const settings=draft.settings[name], f=fields(name);
    const height=hasFooter?620:846;
    const body=panel(host,1114,height);
    body.classList.add("formatList");
    body.setAttribute("role","list");
    if (!rows.length) {
      body.style.fontSize="36px";
      body.textContent="No included items";
      return;
    }
    for (const {cells} of rows) {
      const item=node("formatItem");
      item.setAttribute("role","listitem");
      const line=node("formatLine",cells[0]);
      const values=f.prices.map(i=>cells[i]).filter(Boolean);
      const suffix=(cells[f.subtitle]?" ("+cells[f.subtitle]+")":"")+
        (values.length?" - "+values.join(" | "):"");
      const detail=document.createElement("span");
      detail.textContent=suffix;
      if (name==="Munchies") detail.className="formatMinor";
      line.append(detail);
      item.append(line);
      if (flag(settings[6]) && cells[f.description]) item.append(node("formatDesc",cells[f.description]));
      body.append(item);
    }
    const base=name==="Munchies"?38:40;
    function measure(cols) {
      grid(body,rows.length,cols);
      return fit(body,5,base*1.5);
    }
    const forced=Number(settings[7]);
    let cols=[1,2,3].includes(forced)?forced:1;
    let size=measure(cols);
    if (!forced && rows.length>=7 && (rows.length>=10 || size/base<0.78)) {
      const two=measure(2);
      if (two>=size*1.06) {cols=2;size=two;}
      else {grid(body,rows.length,1);body.style.fontSize=size+"px";}
    }
    body.style.alignContent=rows.length>=5?"space-between":"center";
    body.dataset.columns=cols;
  }

  function placement(draft,board) {
    const names=(draft.footers[board-1] || []).slice();
    return names.sort((a,b)=>Number(draft.settings[a]?.[5] || 99)-Number(draft.settings[b]?.[5] || 99)).slice(0,3);
  }
  function box(host,draft,name,board,info) {
    const names=placement(draft,board);
    const width=board===4?976:names.length===3?351:names.length===2?(names[0]===name?768:299):1082;
    // Reserve the header band even though the sample only displays the body.
    const height=board===4?186:133;
    const opts=draft.settings[name],f=fields(name);
    const items=draft[name].filter(r=>included(name,r)).map(({cells})=>{
      const subtitle=cells[f.subtitle] || "", price=cells[f.prices[0]] || "";
      const label=cells[0]+(subtitle?" ("+subtitle+")":"")+(price?(board===4?" ":" + ")+price:"");
      return {name:cells[0],subtitle,price,label};
    });
    if (!items.length) {
      host.append(node("emptyList","No included items"));
      return;
    }
    const stage=panel(host,width,height);
    const body=node("formatBox");
    body.style.textAlign=(opts[4] || "Center").toLowerCase();
    stage.append(body);
    const columns=flag(opts[3]);
    let count=0;
    if (columns) {
      body.classList.add("formatGrid");
      items.forEach(item=>body.append(node("formatLine",item.label)));
      let best=0,chosen=1;
      for (let n=1;n<=Math.min(items.length,4);n++) {
        grid(body,items.length,n);
        const size=fit(body,4,64);
        if (size>best) {chosen=n;best=size;}
      }
      grid(body,items.length,chosen);
      count=Math.ceil(items.length/chosen);
    } else {
      const separator=board===4?" • ":" · ";
      const options=pack.balanceOptsFromBox(body,{sepText:separator,keepOrder:!!draft.ordered[name]});
      let lines;
      pack.setMeasureHost(body);
      try {lines=pack.balanceItemsIntoLines(items,options);}
      finally {pack.setMeasureHost(null);pack.detachProbe();}
      for (const line of lines) body.append(node("formatLine",line.map(item=>item.label).join(separator)));
      count=lines.length;
    }
    const size=fit(body,4,64);
    body.style.alignContent="center";
    if (info) info.textContent=count+" rows · "+Math.round(size)+"px";
  }
  return {main,box,scale,placement};
})();
