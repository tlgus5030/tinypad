const $ = (id) => document.getElementById(id);
const LEGACY_DEFAULT_CATEGORIES = ["Google", "Social Media", "Development", "AI Services", "Video", "Productivity", "Crypto", "Travel"];
let sites = [], categories = [], editingId = null, currentLogo = "";
let auth = null, db = null, user = null, unsubscribe = null, logosUnsubscribe = null, saveTimer = null;
const logoCache = {};
const MAX_LOGO_DATA_URL_CHARS = 850000;

function toast(message){ const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2200); }
function cleanUrl(value){ let u; try{u=new URL(value.includes("://")?value:"https://"+value)}catch{return null} if(!["http:","https:"].includes(u.protocol))return null; return u; }
function faviconFor(url){ const u=cleanUrl(url); return u ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=128` : ""; }
function hostFor(url){const u=cleanUrl(url);return u?u.hostname.replace(/^www\./,""):"";}
function isEditMode(){return document.body.classList.contains("edit-mode");}
function moveItem(list, from, to){if(to<0||to>=list.length||from===to)return list;const next=[...list];const [item]=next.splice(from,1);next.splice(to,0,item);return next;}
function showLogin(message="Google 계정으로 로그인해 주세요."){
  $("appShell").classList.add("hidden");
  $("loginScreen").classList.remove("hidden");
  $("loginStatus").textContent=message;
}
function showApp(){
  $("loginScreen").classList.add("hidden");
  $("appShell").classList.remove("hidden");
}
function initFirebase(){
  const c=window.FIREBASE_CONFIG;
  if(!c || !c.apiKey || c.apiKey.startsWith("YOUR_") || !window.firebase){
    showLogin("Firebase 설정을 확인할 수 없습니다. firebase-config.js를 확인해 주세요.");
    $("googleLoginBtn").disabled=true;
    return;
  }
  try{
    if(!firebase.apps.length) firebase.initializeApp(c);
    auth=firebase.auth(); db=firebase.firestore();
    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(err=>{
      console.error("Auth persistence error:",err);
      $("loginStatus").textContent="자동 로그인 설정에 실패했습니다. 브라우저 설정을 확인해 주세요.";
    });
    auth.onAuthStateChanged(async u=>{
      user=u;
      if(unsubscribe){unsubscribe();unsubscribe=null;}
      if(logosUnsubscribe){logosUnsubscribe();logosUnsubscribe=null;}
      Object.keys(logoCache).forEach(k=>delete logoCache[k]);
      if(!u){
        sites=[]; categories=[];
        $("syncStatus").textContent="로그인하면 클라우드 동기화가 시작됩니다";
        $("searchInput").value="";
        render();
        showLogin("Google 계정으로 로그인해 주세요.");
        return;
      }
      showApp();
      $("syncStatus").textContent=`${u.email||"로그인됨"} · 클라우드 동기화`;
      const ref=db.collection("users").doc(u.uid);
      unsubscribe=ref.onSnapshot(async snap=>{
        if(snap.exists){
          const d=snap.data();
          sites=Array.isArray(d.sites)?d.sites:[];
          const savedCategories=Array.isArray(d.categories)?d.categories:[];
          categories=savedCategories.filter(c=>!LEGACY_DEFAULT_CATEGORIES.includes(c));
          if(categories.length!==savedCategories.length){
            await ref.set({categories,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
          }
        }else{
          await ref.set({sites:[],categories:[],updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
          sites=[];categories=[];
        }
        render();
      },err=>{
        console.error(err);
        $("syncStatus").textContent="Firestore 읽기 오류 · 보안 규칙을 확인해 주세요";
        toast("저장된 바로가기를 불러오지 못했습니다. Firestore 권한을 확인해 주세요.");
      });
      logosUnsubscribe=ref.collection("logos").onSnapshot(snapshot=>{
        snapshot.docChanges().forEach(change=>{
          if(change.type==="removed") delete logoCache[change.doc.id];
          else logoCache[change.doc.id]=change.doc.data().data||"";
        });
        render();
      },err=>{console.error(err);toast("로고 동기화에 실패했습니다. Firestore 규칙을 확인해 주세요.");});
    },err=>{
      console.error("Auth state error:",err);
      showLogin("로그인 상태를 확인하지 못했습니다. 새로고침 후 다시 시도해 주세요.");
    });
  }catch(e){
    console.error(e);
    showLogin("Firebase 초기화에 실패했습니다. 설정 파일을 확인해 주세요.");
    $("googleLoginBtn").disabled=true;
  }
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
function fillCategorySelect(selected=""){const select=$("siteCategory");select.innerHTML="";if(!categories.length){const option=document.createElement("option");option.value="";option.textContent="카테고리 없음 · 나중에 지정 가능";select.append(option);return;}categories.forEach(cat=>{const option=document.createElement("option");option.value=cat;option.textContent=cat;select.append(option);});select.value=categories.includes(selected)?selected:categories[0];}
function openAdd(){editingId=null;currentLogo="";$("siteDialogTitle").textContent="바로가기 추가";$("siteForm").reset();$("logoPreview").src="";$("logoName").textContent="로고 미리보기";$("logoHint").textContent="주소를 입력하면 파비콘을 자동으로 불러옵니다.";fillCategorySelect();$("aiHint").textContent="AI 로고 생성은 Netlify 환경변수 OPENAI_API_KEY 설정 후 사용할 수 있습니다.";$("siteDialog").showModal();}
function openEdit(id){const s=sites.find(x=>x.id===id);if(!s)return;openAdd();editingId=id;$("siteDialogTitle").textContent="바로가기 수정";$("siteUrl").value=s.url;$("siteName").value=s.name;fillCategorySelect(s.category);currentLogo=s.logoKind==="firestore"?(logoCache[s.id]||""):(s.logo||"");$("logoPreview").src=currentLogo||faviconFor(s.url);$("logoName").textContent=s.name;$("logoHint").textContent="현재 등록된 로고";}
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
    const label=document.createElement("span");label.className="category-row-name";label.textContent=cat;
    const controls=document.createElement("div");controls.className="category-row-tools";
    controls.append(orderButton("위로","↑",()=>moveCategory(index,-1),index===0),orderButton("아래로","↓",()=>moveCategory(index,1),index===categories.length-1));

    const editBtn=document.createElement("button");
    editBtn.type="button";editBtn.className="category-edit-btn";editBtn.textContent="수정";
    editBtn.onclick=()=>{
      const input=document.createElement("input");
      input.type="text";input.maxLength=30;input.value=cat;input.className="category-rename-input";
      input.setAttribute("aria-label","카테고리 이름 수정");
      const saveBtn=document.createElement("button");saveBtn.type="button";saveBtn.className="category-save-btn";saveBtn.textContent="저장";
      const cancelBtn=document.createElement("button");cancelBtn.type="button";cancelBtn.className="category-cancel-btn";cancelBtn.textContent="취소";
      const finish=()=>renderCategories();
      const save=()=>{
        const nextName=input.value.trim();
        if(!nextName){toast("카테고리 이름을 입력해 주세요.");input.focus();return;}
        if(nextName!==cat&&categories.includes(nextName)){toast("이미 존재하는 카테고리입니다.");input.focus();return;}
        if(nextName===cat){finish();return;}
        categories=categories.map(value=>value===cat?nextName:value);
        sites=sites.map(site=>site.category===cat?{...site,category:nextName}:site);
        renderCategories();render();scheduleSave();toast("카테고리 이름을 변경했습니다.");
      };
      saveBtn.onclick=save;cancelBtn.onclick=finish;
      input.addEventListener("keydown",event=>{
        if(event.key==="Enter"){event.preventDefault();save();}
        if(event.key==="Escape"){event.preventDefault();finish();}
      });
      label.replaceWith(input);
      controls.replaceChildren(saveBtn,cancelBtn);
      input.focus();input.select();
    };

    const deleteBtn=document.createElement("button");deleteBtn.type="button";deleteBtn.textContent="삭제";
    deleteBtn.disabled=sites.some(s=>s.category===cat);deleteBtn.title=deleteBtn.disabled?"이 카테고리에 등록된 사이트가 있습니다.":"";
    deleteBtn.onclick=()=>{categories=categories.filter(x=>x!==cat);renderCategories();render();scheduleSave();};
    row.append(label,controls,editBtn,deleteBtn);$("categoryList").append(row);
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
  const item={id,url:u.href,name:$("siteName").value.trim(),category:$("siteCategory").value||"",logo,logoKind};
  if(editingId)sites=sites.map(s=>s.id===editingId?item:s);else sites.push(item);
  $("siteDialog").close();render();scheduleSave();toast("바로가기를 저장했습니다.");
};
$("categoryForm").onsubmit=e=>{e.preventDefault();const name=$("categoryName").value.trim();if(!name)return;if(categories.includes(name)){toast("이미 존재하는 카테고리입니다.");return;}categories.push(name);$("categoryName").value="";renderCategories();render();scheduleSave();};
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$("googleLoginBtn").onclick=async()=>{
  if(!auth){$("loginStatus").textContent="Firebase 연결을 확인할 수 없습니다.";return;}
  const btn=$("googleLoginBtn");
  btn.disabled=true; $("loginStatus").textContent="Google 로그인 창을 여는 중...";
  try{
    await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  }catch(e){
    console.error("Google sign-in error:",e);
    const messages={
      "auth/operation-not-allowed":"Firebase Authentication에서 Google 로그인 제공업체를 사용 설정해 주세요.",
      "auth/unauthorized-domain":"Firebase Authentication의 승인된 도메인에 현재 사이트 도메인을 추가해 주세요.",
      "auth/popup-blocked":"브라우저에서 팝업이 차단되었습니다. 팝업 허용 후 다시 시도해 주세요.",
      "auth/popup-closed-by-user":"로그인 창이 닫혔습니다. 다시 로그인해 주세요."
    };
    $("loginStatus").textContent=messages[e.code]||`로그인에 실패했습니다: ${e.message||e.code}`;
  }finally{btn.disabled=false;}
};
$("logoutBtn").onclick=()=>{if(auth&&confirm("로그아웃할까요?"))auth.signOut().catch(e=>toast(e.message));};$("themeBtn").onclick=()=>document.body.classList.toggle("light");
$("editModeBtn").onclick=()=>{const enabled=!isEditMode();document.body.classList.toggle("edit-mode",enabled);$("editModeBtn").setAttribute("aria-pressed",String(enabled));toast(enabled?"편집 모드가 켜졌습니다.":"편집 모드가 꺼졌습니다.");render();};
const draft=localStorage.getItem("myLinksDraft");if(draft){try{const d=JSON.parse(draft);sites=d.sites||[];categories=(d.categories||[]).filter(c=>!LEGACY_DEFAULT_CATEGORIES.includes(c));}catch{}}
initFirebase();render();
