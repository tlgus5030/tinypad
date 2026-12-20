const $ = (id) => document.getElementById(id);
const DEFAULT_CATEGORIES = ["Google", "Social Media", "Development", "AI Services", "Video", "Productivity", "Crypto", "Travel"];
let sites = [], categories = [...DEFAULT_CATEGORIES], editingId = null, currentLogo = "";
let auth = null, db = null, user = null, unsubscribe = null, logosUnsubscribe = null, saveTimer = null;
const logoCache = {};
const MAX_LOGO_DATA_URL_CHARS = 850000;

function toast(message){ const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2200); }
function cleanUrl(value){ let u; try{u=new URL(value.includes("://")?value:"https://"+value)}catch{return null} if(!["http:","https:"].includes(u.protocol))return null; return u; }
function faviconFor(url){ const u=cleanUrl(url); return u ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=128` : ""; }
function hostFor(url){const u=cleanUrl(url);return u?u.hostname.replace(/^www\./,""):"";}
function isEditMode(){return document.body.classList.contains("edit-mode");}
function moveItem(list, from, to){if(to<0||to>=list.length||from===to)return list;const next=[...list];const [item]=next.splice(from,1);next.splice(to,0,item);return next;}
function initFirebase(){
  const c=window.FIREBASE_CONFIG;
  if(!c || !c.apiKey || c.apiKey.startsWith("YOUR_") || !window.firebase){ $("syncStatus").textContent="로컬 미리보기 · Firebase 설정 필요"; return; }
  try{
    firebase.initializeApp(c); auth=firebase.auth(); db=firebase.firestore();
    auth.onAuthStateChanged(async u=>{
      user=u;
      $("loginBtn").classList.toggle("hidden",!!u); $("logoutBtn").classList.toggle("hidden",!u);
      if(unsubscribe){unsubscribe();unsubscribe=null;}
      if(logosUnsubscribe){logosUnsubscribe();logosUnsubscribe=null;}
      Object.keys(logoCache).forEach(k=>delete logoCache[k]);
      if(u){
        $("syncStatus").textContent=`${u.email||"로그인됨"} · 클라우드 동기화`;
        const ref=db.collection("users").doc(u.uid);
        unsubscribe=ref.onSnapshot(async snap=>{
          if(snap.exists){const d=snap.data();sites=d.sites||[];categories=d.categories||[...DEFAULT_CATEGORIES];}
          else await ref.set({sites:[],categories:DEFAULT_CATEGORIES,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
          render();
        },err=>{console.error(err);$("syncStatus").textContent="Firestore 읽기 오류 · 보안 규칙을 확인해 주세요";});
        logosUnsubscribe=ref.collection("logos").onSnapshot(snapshot=>{
          snapshot.docChanges().forEach(change=>{
            if(change.type==="removed") delete logoCache[change.doc.id];
            else logoCache[change.doc.id]=change.doc.data().data||"";
          });
          render();
        },err=>{console.error(err);toast("로고 동기화에 실패했습니다. Firestore 규칙을 확인해 주세요.");});
      }else{
        $("syncStatus").textContent="로그인하면 여러 기기에서 동기화됩니다";
        sites=[];categories=[...DEFAULT_CATEGORIES];render();
      }
    });
  }catch(e){console.error(e);$("syncStatus").textContent="Firebase 설정을 확인해 주세요";}
}
async function persist(){
  if(user&&db){
    try{
      const cloudSites=sites.map(site=>{const copy={...site};if(copy.logoKind==="firestore")copy.logo="";return copy;});
      await db.collection("users").doc(user.uid).set({sites:cloudSites,categories,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    }catch(e){console.error(e);toast("저장 실패: Firebase 권한 또는 문서 크기를 확인해 주세요.");}
  }else{
    localStorage.setItem("myLinksDraft",JSON.stringify({sites,categories}));
    $("syncStatus").textContent="로컬 미리보기 · 로그인하면 클라우드 동기화";
  }
}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(persist,350);}
async function compressLogoToWebP(dataUrl){
  if(!dataUrl.startsWith("data:image/"))return dataUrl;
  const image=new Image();image.src=dataUrl;await image.decode();
  const scale=Math.min(1,256/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext("2d");ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [0.82,0.72,0.62,0.52,0.42]){const result=canvas.toDataURL("image/webp",quality);if(result.startsWith("data:image/webp")&&result.length<=MAX_LOGO_DATA_URL_CHARS)return result;}
  throw new Error("로고 용량이 너무 큽니다. 다른 이미지를 생성해 주세요.");
}
async function saveCloudLogo(siteId,dataUrl){
  if(!user||!db)return;
  if(!dataUrl.startsWith("data:image/webp")||dataUrl.length>MAX_LOGO_DATA_URL_CHARS)throw new Error("압축된 WebP 로고가 Firestore 저장 한도를 초과합니다.");
  await db.collection("users").doc(user.uid).collection("logos").doc(siteId).set({data:dataUrl,format:"webp",updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  logoCache[siteId]=dataUrl;
}
function render(){
  const q=$("searchInput").value.trim().toLowerCase(); const root=$("content"); root.innerHTML="";
  const filtered=sites.filter(s=>(s.name+" "+s.url+" "+s.category).toLowerCase().includes(q));
  if(!filtered.length){root.innerHTML=`<div class="empty-state"><div class="empty-icon">✦</div><h2>${q?"검색 결과가 없습니다":"나만의 바로가기를 만들어 보세요"}</h2><p>${q?"다른 검색어를 입력해 보세요.":"첫 번째 사이트를 추가하면 이곳에 카테고리별로 정리됩니다."}</p><button class="primary-btn" id="emptyAddDynamic">${q?"바로가기 추가":"첫 바로가기 추가"}</button></div>`;$("emptyAddDynamic").onclick=openAdd;return;}
  categories.forEach((cat,catIndex)=>{
    const group=filtered.filter(s=>s.category===cat); if(!group.length)return;
    const section=document.createElement("section");section.className="category-section";
    const heading=document.createElement("div");heading.className="category-heading";
    const title=document.createElement("h2");title.textContent=cat;
    const count=document.createElement("span");count.textContent=`${group.length}개`;
    heading.append(title,count);
    if(isEditMode()){
      const controls=document.createElement("div");controls.className="order-tools";
      controls.append(orderButton("위로", "↑", ()=>moveCategory(catIndex,-1),catIndex===0),orderButton("아래로","↓",()=>moveCategory(catIndex,1),catIndex===categories.length-1));
      heading.append(controls);
    }
    const grid=document.createElement("div");grid.className="site-grid";
    group.forEach(site=>grid.appendChild(siteCard(site,group)));
    section.append(heading,grid);root.appendChild(section);
  });
  const uncategorized=filtered.filter(s=>!categories.includes(s.category));
  if(uncategorized.length){const sec=document.createElement("section");sec.className="category-section";sec.innerHTML='<div class="category-heading"><h2>기타</h2></div>';const grid=document.createElement("div");grid.className="site-grid";uncategorized.forEach(s=>grid.appendChild(siteCard(s,uncategorized)));sec.appendChild(grid);root.appendChild(sec);}
}
function orderButton(title,label,action,disabled=false){
  const btn=document.createElement("button");btn.type="button";btn.className="order-btn";btn.title=title;btn.setAttribute("aria-label",title);btn.textContent=label;btn.disabled=disabled;
  btn.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();action();});return btn;
}
function moveCategory(index,delta){categories=moveItem(categories,index,index+delta);render();renderCategoriesIfOpen();scheduleSave();}
function renderCategoriesIfOpen(){if($("categoryDialog").open)renderCategories();}
function moveSite(siteId,delta){
  const site=sites.find(s=>s.id===siteId);if(!site)return;
  const siblings=sites.filter(s=>s.category===site.category);const index=siblings.findIndex(s=>s.id===siteId);const target=index+delta;
  if(target<0||target>=siblings.length)return;
  const a=sites.findIndex(s=>s.id===siblings[index].id),b=sites.findIndex(s=>s.id===siblings[target].id);
  [sites[a],sites[b]]=[sites[b],sites[a]];render();scheduleSave();
}
function siteCard(site,group){
  const a=document.createElement("a");a.className="site-card";a.href=site.url;a.target="_blank";a.rel="noopener noreferrer";
  const img=document.createElement("img");img.className="site-logo";img.src=site.logoKind==="firestore"?(logoCache[site.id]||faviconFor(site.url)):(site.logo||faviconFor(site.url));img.alt="";img.onerror=()=>{img.src="https://www.google.com/s2/favicons?domain=example.com&sz=128";};
  const name=document.createElement("span");name.className="site-name";name.textContent=site.name;
  const host=document.createElement("span");host.className="site-host";host.textContent=hostFor(site.url);
  a.append(img,name,host);
  if(isEditMode()){
    const tools=document.createElement("div");tools.className="card-tools";
    const edit=document.createElement("button");edit.className="mini-tool";edit.type="button";edit.title="수정";edit.textContent="✎";edit.onclick=e=>{e.preventDefault();e.stopPropagation();openEdit(site.id);};
    const del=document.createElement("button");del.className="mini-tool";del.type="button";del.title="삭제";del.textContent="×";del.onclick=e=>{e.preventDefault();e.stopPropagation();if(confirm(`${site.name} 바로가기를 삭제할까요?`)){sites=sites.filter(x=>x.id!==site.id);if(user&&db)db.collection("users").doc(user.uid).collection("logos").doc(site.id).delete().catch(console.error);delete logoCache[site.id];render();scheduleSave();}};
    const groupIndex=group.findIndex(s=>s.id===site.id);
    tools.append(orderButton("위로","↑",()=>moveSite(site.id,-1),groupIndex===0),orderButton("아래로","↓",()=>moveSite(site.id,1),groupIndex===group.length-1),edit,del);
    a.appendChild(tools);
  }
  return a;
}
function openAdd(){editingId=null;currentLogo="";$("siteDialogTitle").textContent="바로가기 추가";$("siteForm").reset();$("logoPreview").src="";$("logoName").textContent="로고 미리보기";$("logoHint").textContent="주소를 입력하면 파비콘을 자동으로 불러옵니다.";$("siteCategory").innerHTML=categories.map(c=>`<option></option>`).join("");[...$("siteCategory").options].forEach((o,i)=>o.textContent=categories[i]);$("siteCategory").value=categories[0]||"기타";$("aiHint").textContent="AI 로고 생성은 Netlify 환경변수 OPENAI_API_KEY 설정 후 사용할 수 있습니다.";$("siteDialog").showModal();}
function openEdit(id){const s=sites.find(x=>x.id===id);if(!s)return;openAdd();editingId=id;$("siteDialogTitle").textContent="바로가기 수정";$("siteUrl").value=s.url;$("siteName").value=s.name;$("siteCategory").innerHTML=categories.map(c=>`<option></option>`).join("");[...$("siteCategory").options].forEach((o,i)=>o.textContent=categories[i]);$("siteCategory").value=s.category;currentLogo=s.logoKind==="firestore"?(logoCache[s.id]||""):(s.logo||"");$("logoPreview").src=currentLogo||faviconFor(s.url);$("logoName").textContent=s.name;$("logoHint").textContent="현재 등록된 로고";}
async function fetchSiteInfo(){
  const u=cleanUrl($("siteUrl").value);if(!u){toast("올바른 사이트 주소를 입력해 주세요.");return;}
  $("siteUrl").value=u.href;$("logoPreview").src=faviconFor(u.href);$("logoName").textContent=u.hostname;$("logoHint").textContent="사이트 파비콘을 불러왔습니다.";
  if(!$("siteName").value)$("siteName").value=u.hostname.replace(/^www\./,"").split(".")[0];currentLogo=faviconFor(u.href);
}
async function generateAiLogo(){
  const name=$("siteName").value.trim()||hostFor($("siteUrl").value);const url=$("siteUrl").value.trim();if(!url){toast("먼저 사이트 주소를 입력해 주세요.");return;}
  $("aiLogoBtn").disabled=true;$("aiLogoBtn").textContent="생성 중...";
  try{const res=await fetch("/.netlify/functions/generate-logo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,url})});const data=await res.json();if(!res.ok)throw new Error(data.error||"AI 로고 생성에 실패했습니다.");currentLogo=await compressLogoToWebP(data.imageUrl);$("logoPreview").src=currentLogo;$("logoName").textContent="AI 로고 생성 완료";$("logoHint").textContent="저장하면 이 로고가 바로가기에 적용됩니다.";toast("AI 로고를 생성했습니다.");}
  catch(e){$("aiHint").textContent=e.message;toast(e.message);}finally{$("aiLogoBtn").disabled=false;$("aiLogoBtn").textContent="AI 생성";}
}
function openCategories(){renderCategories();$("categoryDialog").showModal();}
function renderCategories(){
  $("categoryList").innerHTML="";
  categories.forEach((cat,index)=>{
    const row=document.createElement("div");row.className="category-row";
    const label=document.createElement("span");label.textContent=cat;
    const controls=document.createElement("div");controls.className="category-row-tools";
    controls.append(orderButton("위로","↑",()=>moveCategory(index,-1),index===0),orderButton("아래로","↓",()=>moveCategory(index,1),index===categories.length-1));
    const btn=document.createElement("button");btn.textContent="삭제";btn.disabled=sites.some(s=>s.category===cat);btn.title=btn.disabled?"이 카테고리에 등록된 사이트가 있습니다.":"";
    btn.onclick=()=>{categories=categories.filter(x=>x!==cat);renderCategories();render();scheduleSave();};
    row.append(label,controls,btn);$("categoryList").append(row);
  });
}
$("addSiteBtn").onclick=openAdd;$("emptyAddBtn").onclick=openAdd;$("manageCategoriesBtn").onclick=openCategories;$("searchInput").oninput=render;$("fetchInfoBtn").onclick=fetchSiteInfo;$("aiLogoBtn").onclick=generateAiLogo;
$("siteUrl").addEventListener("change",fetchSiteInfo);
$("siteForm").onsubmit=async e=>{
  e.preventDefault();const u=cleanUrl($("siteUrl").value);if(!u){toast("올바른 주소를 입력해 주세요.");return;}
  const id=editingId||crypto.randomUUID();let logo=currentLogo||faviconFor(u.href),logoKind="url";
  try{if(logo.startsWith("data:image/")){logo=await compressLogoToWebP(logo);if(user&&db){await saveCloudLogo(id,logo);logoKind="firestore";logo="";}else logoKind="data";}
    else if(editingId){const previous=sites.find(s=>s.id===editingId);if(previous?.logoKind==="firestore"&&!currentLogo){logoKind="firestore";logo="";}}
  }catch(err){console.error(err);toast(err.message||"AI 로고 저장에 실패했습니다.");return;}
  const item={id,url:u.href,name:$("siteName").value.trim(),category:$("siteCategory").value||"기타",logo,logoKind};
  if(editingId)sites=sites.map(s=>s.id===editingId?item:s);else sites.push(item);
  $("siteDialog").close();render();scheduleSave();toast("바로가기를 저장했습니다.");
};
$("categoryForm").onsubmit=e=>{e.preventDefault();const name=$("categoryName").value.trim();if(!name)return;if(categories.includes(name)){toast("이미 존재하는 카테고리입니다.");return;}categories.push(name);$("categoryName").value="";renderCategories();render();scheduleSave();};
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$("loginBtn").onclick=()=>{if(!auth){toast("먼저 Firebase 설정을 완료해 주세요.");return;}auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(e=>toast(e.message));};
$("logoutBtn").onclick=()=>auth&&auth.signOut();$("themeBtn").onclick=()=>document.body.classList.toggle("light");
$("editModeBtn").onclick=()=>{const enabled=!isEditMode();document.body.classList.toggle("edit-mode",enabled);$("editModeBtn").setAttribute("aria-pressed",String(enabled));toast(enabled?"편집 모드가 켜졌습니다.":"편집 모드가 꺼졌습니다.");render();};
const draft=localStorage.getItem("myLinksDraft");if(draft){try{const d=JSON.parse(draft);sites=d.sites||[];categories=d.categories||[...DEFAULT_CATEGORIES];}catch{}}
initFirebase();render();
