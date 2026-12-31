const WatchTools = (() => {
  const $=id=>document.getElementById(id);
  const headers={"X-Toki-Dash":"1","Content-Type":"application/json"};
  async function post(endpoint,body) {
    const response=await fetch("/api/dash/"+endpoint,{method:"POST",headers,body:JSON.stringify(body)});
    const result=await response.json();
    if (!response.ok) throw Error(result.error || "Local Dash unavailable.");
    return result;
  }
  function notifications(openItem) {
    const panel=$("notifications"), list=$("events");
    let current={},busy=false;
    const date=t=>new Date(t*1000).toLocaleString();
    function draw(data) {
      current=data;
      const events=data.events || [];
      $("alerts").textContent="Notifications"+(data.unread?" ("+data.unread+")":"");
      $("lastCheck").textContent=data.message || (data.checked?"Checked "+date(data.checked)+" · Every 15 minutes":"Connecting to Toast…");
      $("macAlerts").checked=!!data.mac;
      $("macAlerts").disabled=!data.checked;
      $("phoneAlerts").textContent=data.phone?"Phone push enabled":"";
      $("allRead").disabled=!data.unread;
      list.replaceChildren();
      for (const event of events) {
        if ($("eventFilter").value!=="all" && event.kind!==$("eventFilter").value) continue;
        const card=document.createElement("article");
        card.className=event.read?"seen":"unread";
        const heading=document.createElement("strong");
        heading.textContent=event.name;
        const info=document.createElement("small");
        info.textContent=event.group+" · "+date(event.at);
        const description=document.createElement("div");
        description.textContent=event.kind==="new"?"New · "+(event.price || "Price unavailable"):
          "Price · "+(event.old || "Unknown")+" → "+(event.price || "Unknown");
        const view=document.createElement("button");
        view.textContent="Find in editor";
        view.onclick=()=>{panel.close();openItem(event);};
        card.append(heading,info,description,view);
        if (!event.read) {
          const read=document.createElement("button");
          read.textContent="Mark read";
          read.onclick=()=>refresh("read",[event.id]);
          card.append(read);
        }
        list.append(card);
      }
      if (!list.children.length) list.textContent=events.length?"No matching alerts.":"No alerts yet. New Toast items, options and price changes will appear here.";
    }
    async function refresh(action,ids) {
      if (busy) return;
      busy=true;
      $("notificationError").textContent="";
      $("checkNow").disabled=true;
      try {
        let data;
        if (action) data=await post("notifications",{action,ids});
        else {
          const response=await fetch("/api/dash/menu",{headers,cache:"no-store"});
          if (!response.ok) throw Error("Open in local Dash.");
          data=await response.json();
        }
        draw(data);
      } catch (error) {
        $("macAlerts").checked=!!current.mac;
        $("notificationError").textContent=error.message;
      } finally {
        busy=false;
        $("checkNow").disabled=false;
      }
    }
    $("alerts").onclick=()=>{panel.showModal();refresh();};
    $("closeAlerts").onclick=()=>panel.close();
    $("allRead").onclick=()=>refresh("read",current.events.map(e=>e.id));
    $("eventFilter").onchange=()=>draw(current);
    $("macAlerts").onchange=()=>refresh($("macAlerts").checked?"mac-on":"mac-off");
    $("checkNow").onclick=()=>refresh("check");
    if (location.hash==="#notifications") $("alerts").click();
    else refresh();
    setInterval(()=>{if (!document.hidden && !panel.open) refresh();},60000);
  }

  function uploader() {
    const plate=window.TOKI_MENUIMG;
    const file=$("photoFile"), canvas=$("plate"), area=$("photoControls");
    const sliders=["scale","x","y"].map(key=>$("photo-"+key));
    let image,analysis,source,generation=0;
    function clear() {
      generation++;
      image=analysis=source=null;
      file.value="";
      area.hidden=true;
      $("image").readOnly=false;
      $("photoStatus").textContent="";
      $("editDone").disabled=false;
    }
    function paint() {
      if (!image) return;
      const [scale,x,y]=sliders.map(input=>Number(input.value));
      const rect=plate.layout(analysis,scale,x,y);
      const ctx=canvas.getContext("2d");
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,rect.left,rect.top,rect.width,rect.height);
      for (const slider of sliders) slider.nextElementSibling.textContent=slider.value;
    }
    function reset() {
      sliders.forEach((s,i)=>s.value=i?0:100);
      paint();
    }
    file.onchange=async()=>{
      const selected=file.files[0];
      if (!selected) return;
      clear();
      const token=generation;
      const url=URL.createObjectURL(selected);
      $("editDone").disabled=true;
      try {
        if (!["image/png","image/jpeg","image/webp"].includes(selected.type) || selected.size>20000000) {
          throw Error("Choose a PNG, JPEG or WebP up to 20 MB.");
        }
        const img=await plate.loadImage(url);
        if (token!==generation) return;
        const factor=Math.min(1,plate.SOURCE_MAX/Math.max(img.naturalWidth,img.naturalHeight));
        const input=document.createElement("canvas");
        input.width=Math.max(1,Math.round(img.naturalWidth*factor));
        input.height=Math.max(1,Math.round(img.naturalHeight*factor));
        input.getContext("2d").drawImage(img,0,0,input.width,input.height);
        source=input.toDataURL("image/webp",.96);
        image=input;
        analysis=plate.analyzeImage(image);
        $("photoStatus").textContent=(analysis.hasTransparency?"":"Opaque background will be visible. ")+
          "Done saves a new local image. No live changes.";
        area.hidden=false;
        $("image").readOnly=true;
        reset();
      } catch(error) {
        if (token===generation) {clear();$("photoStatus").textContent=error.message;}
      } finally {
        URL.revokeObjectURL(url);
        if (token===generation) $("editDone").disabled=false;
      }
    };
    $("choosePhoto").onclick=()=>file.click();
    $("discardPhoto").onclick=clear;
    $("resetPhoto").onclick=reset;
    sliders.forEach(s=>s.oninput=paint);
    async function save(menu,name) {
      const [scale,x,y]=sliders.map(s=>Number(s.value));
      return post("image",{menu,name,scale,x,y,source,display:canvas.toDataURL("image/webp",.95)});
    }
    return {clear,save,pending:()=>!!image};
  }
  return {notifications,uploader};
})();
