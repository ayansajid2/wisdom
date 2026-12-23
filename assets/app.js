const SLUGS={"raast":"raast-ibft-jazzcash-easypaisa-pakistan-explained","mohenjo-daro":"mohenjo-daro-indus-valley-civilisation-explained","electricity-bill":"why-electricity-bill-high-pakistan-explained","smog":"why-lahore-smog-happens-explained","solar":"solar-net-billing-pakistan-explained","water-crisis":"pakistan-water-crisis-indus-explained","petrol-price":"petrol-price-pakistan-today-december-2026-explained","reko-diq":"reko-diq-pakistan-copper-gold-mine-explained","imf":"imf-pakistan-december-2026-review-explained","cop31":"cop31-antalya-climate-summit-35-by-35-pledge","starlink":"starlink-pakistan-satellite-internet-rules","policy-rate":"pakistan-policy-rate-12-percent-october-2026","sports-value":"true-value-of-sports","truck-art":"pakistan-truck-art","cricket-tour":"england-cricket-tour-2026-odi-t20","midterms":"us-midterm-elections-2026-vote-count-explained","melbourne-cup":"melbourne-cup-2026-winner-point-of-law","ai-controls":"ai-export-controls-fable-5-mythos-5","gold-dollar":"gold-silver-dollar-price-pakistan-explained"};
function articleUrl(a){return SLUGS[a.id] ? "articles/"+SLUGS[a.id]+".html" : "article.html?id="+encodeURIComponent(a.id)}
// Deep category colours (same map as the static cards in index.html).
// The third value in cats[] is the legacy pastel bg, kept for compatibility.
const cats=[["Politics","🏛️","#ede9fe"],["Sport","⚽","#fff1e6"],["Technology","💻","#e6f4ff"],["Economy","📈","#fff8e1"],["Education","🎓","#e8f0ff"],["Health","🩺","#fde8ef"],["Lifestyle","✨","#fff1e6"],["Culture","🎭","#f3e8ff"],["Science","🔬","#e0f7f4"],["Other","📝","#eef0f5"]];
const CATBG={"Politics":"#7c2d12","Sport":"#0b4d2e","Technology":"#134e4a","Economy":"#92400e","Education":"#4a2c6d","Health":"#9d174d","Lifestyle":"#b45309","Culture":"#c2410c","Science":"#166534","Other":"#57534e"};
// Reading time as printed in each article's own byline.
const READMIN={"raast":"5 min read","mohenjo-daro":"5 min read","electricity-bill":"5 min read","smog":"5 min read","solar":"5 min read","water-crisis":"5 min read","petrol-price":"3 min read","reko-diq":"5 min read","imf":"5 min read","cop31":"4 min read","starlink":"4 min read","policy-rate":"4 min read","sports-value":"4 min read","truck-art":"4 min read","cricket-tour":"3 min read","midterms":"4 min read","melbourne-cup":"3 min read","ai-controls":"4 min read","gold-dollar":"4 min read"};
// Published articles only. Submissions are NOT merged in here: they live
// in the GitHub moderation queue until approved, then become a static
// page + an entry in assets/articles.js. Drafts use a separate key
// (wisdom_draft) and are never shown as published articles.
const allArticles=()=>[...(window.WISDOM_ARTICLES||[])];
function card(a){
  const bg=CATBG[a.category]||CATBG.Other;
  const initial=(a.category||"W").charAt(0).toUpperCase();
  const mins=READMIN[a.id]||"4 min read";
  const thumb = a.image
    ? `<div class="thumb thumb-photo"><span class="pill">${escapeHtml(a.category.toUpperCase())}</span><img src="${escapeHtml(a.image)}" alt="" width="1200" height="675" loading="lazy"></div>`
    : `<div class="thumb thumb-type" style="background:${bg}"><span class="pill">${escapeHtml(a.category.toUpperCase())}</span><span class="thumb-initial" aria-hidden="true">${initial}</span><span class="thumb-word" aria-hidden="true">${escapeHtml(a.category)}</span></div>`;
  return `<a class="card" href="${articleUrl(a)}">${thumb}<div class="cb"><h3>${escapeHtml(a.title)}</h3><div class="by">By ${escapeHtml(a.author||"Community")} · ${escapeHtml(a.date||"Today")} <span class="badge">Community</span></div><p>${escapeHtml(a.summary||"")}</p><div class="foot"><b>${mins}</b><span class="rd">Read Article →</span></div></div></a>`;
}
function escapeHtml(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
if(document.getElementById("grid")){
  const grid=document.getElementById("grid"),catbox=document.getElementById("catbox");
  const search=document.getElementById("search"),count=document.getElementById("resultCount"),
        empty=document.getElementById("emptyState"),allBtn=document.getElementById("all"),
        clearBtn=document.getElementById("clearSearch");
  let activeCat="",query="";
  catbox.innerHTML=cats.map(c=>`<button class="cat" data-cat="${c[0]}" aria-pressed="false"><i aria-hidden="true">${c[1]}</i>${c[0]}</button>`).join("");
  function render(){
    let arr=allArticles();
    if(activeCat) arr=arr.filter(a=>a.category===activeCat);
    if(query){
      const q=query.toLowerCase();
      arr=arr.filter(a=>[a.title,a.summary,a.category,a.author].join(" ").toLowerCase().includes(q));
    }
    grid.innerHTML=arr.map(card).join("");
    const total=document.getElementById("total");
    if(total) total.textContent=allArticles().length;
    if(count) count.textContent=arr.length===allArticles().length ? "" : arr.length+" of "+allArticles().length+" articles";
    if(empty) empty.hidden=arr.length>0;
    catbox.querySelectorAll(".cat").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.cat===activeCat)));
  }
  function setCat(cat){
    activeCat=(activeCat===cat)?"":cat;
    render();
    if(activeCat) document.getElementById("articles").scrollIntoView({behavior:"smooth"});
  }
  catbox.addEventListener("click",e=>{const b=e.target.closest("[data-cat]");if(b) setCat(b.dataset.cat);});
  if(search) search.addEventListener("input",()=>{query=search.value.trim();render();});
  if(allBtn) allBtn.onclick=()=>{activeCat="";query="";if(search) search.value="";render();};
  if(clearBtn) clearBtn.onclick=()=>{activeCat="";query="";if(search) search.value="";render();search&&search.focus();};
  // Deep link: index.html?cat=Technology (used by the footer category links).
  const params=new URLSearchParams(location.search);
  if(params.get("cat")) activeCat=params.get("cat");
  render();
}
