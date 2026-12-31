const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../js/watch-model.js");

test("shortening a name preserves the Toast link and is reversible", () => {
  const item = {id:"s", name:"OliToki Yang Nyeom (sweet, sticky, and mild spice)", price:0, group:"Crunch Sauce"};
  const catalog = new Map([[item.id,item]]);
  const row = model.fromToast("Sauces",item);
  model.match("Sauces",[row],catalog);
  assert.equal(model.state("Sauces",row,catalog),"Linked");
  row.cells[0]="OliToki Yang Nyeom";
  assert.equal(model.state("Sauces",row,catalog),"Linked (edited)");
  assert.deepEqual(row.links,["s"]);
  row.cells[0]=item.name;
  assert.equal(model.state("Sauces",row,catalog),"Linked");
  assert.equal(model.state("Sauces",row,new Map()),"Source missing");
});

test("aliases and ambiguous sources need confirmation", () => {
  const row=model.fromToast("Drinks",{name:"Soy Milk"});
  const catalog=new Map([["a",{id:"a",name:"Soy Drink",group:"Asian / Other Drinks"}]]);
  model.match("Drinks",[row],catalog);
  assert.equal(model.state("Drinks",row,catalog),"Suggested match");
  const sauce=model.fromToast("Sauces",{name:"Ai-Oli"});
  const options=new Map(["a","b"].map(id=>[id,{id,name:"Ai-Oli",group:"Dipping Sauce"}]));
  model.match("Sauces",[sauce],options);
  assert.deepEqual(sauce.links,[]);
  assert.equal(model.state("Sauces",sauce,options),"Suggested match");
});

test("shared dishes keep every parent and all three prices", () => {
  const item={id:"m",name:"Dippers",groups:["Rice Bowls · Items","Crispy Chicken or Tofu · Items"],
    sizes:["S $8.25","M $13.75","L $18.25"],description:"Sauce on side"};
  const row=model.fromToast("Bowls",item);
  const catalog=new Map([["m",item]]);
  model.match("Bowls",[row],catalog);
  assert.equal(model.state("Bowls",row,catalog),"Linked");
  assert.deepEqual(row.cells.slice(1,4),item.sizes);
  assert.equal(row.cells[5],item.description);
  row.cells[6]="1";
  assert.equal(model.state("Bowls",row,catalog),"Linked (edited)");
  row.cells[8]="0";
  assert.equal(model.included("Bowls",row),false);
});

test("board settings, inventory and slide edits stay in the preview",()=>{
  const tabs={announcements:{gid:"a",start:1,rows:[["Title"],["Untouched"]]}};
  for (const name of model.targets) {
    tabs[model.tabId(name)]={gid:name,start:4,rows:[[],[],[name,"0","",""],[],["Tea"]]};
  }
  const draft=model.seed(tabs,new Map());
  draft.settings.Drinks[3]="Yes";
  draft.footers[1].push("Drinks");
  draft.Drinks[0].cells[0]="Changed";
  draft.announcements[0][0]="Draft";
  const rows=model.previewRows(tabs,draft);
  assert.equal(rows.Handhelds[2][3],"Drinks");
  assert.equal(rows.Drinks[2][3],"Yes");
  assert.equal(rows.Drinks[4][0],"Changed");
  assert.equal(rows.a[1][0],"Draft");
  assert.equal(tabs.drinks.rows[4][0],"Tea");
  assert.equal(tabs.announcements.rows[1][0],"Untouched");
});

test("existing board overrides compare against Toast, including after restoring the source",()=>{
  const item={id:"b",name:"Bowl",description:"Choose a protein",price:12.5};
  const catalog=new Map([[item.id,item]]);
  const row=model.fromToast("Bowls",item);
  row.links=[item.id];
  row.cells[5]="Short copy";
  row.cells[1]="$14.00";
  row.original=row.cells.slice();
  assert.deepEqual(model.differences("Bowls",row,catalog),{
    description:["Choose a protein"],price0:["$12.50"]
  });
  row.cells[1]="12.5";
  row.cells[5]=item.description;
  assert.equal(model.state("Bowls",row,catalog),"Linked");
  row.cells[5]="";
  assert.deepEqual(model.differences("Bowls",row,catalog),{description:[item.description]});
  row.cells[5]=item.description;
  row.cells[1]="";
  assert.deepEqual(model.differences("Bowls",row,catalog),{price0:["$12.50"]});
});

test("size overrides identify changed and removed tiers without flagging matching prices",()=>{
  const item={id:"w",name:"Wings",sizes:["S $8.25","M $13.75","L $18.25"]};
  const row=model.fromToast("Munchies",item);
  row.links=[item.id];
  row.cells[1]="S 8.25";
  row.cells[2]="M $14.20";
  row.cells[3]="";
  assert.deepEqual(model.differences("Munchies",row,new Map([[item.id,item]])),{
    price1:["M $13.75"],price2:["L $18.25"]
  });
});

test("an intentionally unpriced drink is not a price mismatch",()=>{
  const item={id:"c",name:"Cola",price:1.95};
  const row=model.fromToast("Drinks",item);
  row.links=[item.id];
  const catalog=new Map([[item.id,item]]);
  assert.deepEqual(model.differences("Drinks",row,catalog),{});
  row.cells[2]="$2";
  assert.deepEqual(model.differences("Drinks",row,catalog),{price0:["$1.95"]});
});
