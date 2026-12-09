(() => {
"use strict";
const root = document.getElementById("schoolCalendarApp");
if (!root || typeof supabaseClient === "undefined") return;
const role = document.body.dataset.calendarRole;
const admin = role === "admin";
const columns = "id,title,description,event_date,start_time,end_time,location,category";
let events = [], month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selected = key(new Date()), editing = null;
const $ = s => document.querySelector(s);
function key(d) { return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function date(k) { const a=k.split("-").map(Number); return new Date(a[0],a[1]-1,a[2]); }
function fmt(k,opts) { return date(k).toLocaleDateString(undefined,opts || {weekday:"long",day:"numeric",month:"long",year:"numeric"}); }
function msg(t,type) { const n=$("#calendarMessage"); n.textContent=t; n.className="calendar-message "+(type||""); n.hidden=!t; }
function time(t) { if(!t)return ""; const a=t.split(":"); const d=new Date(); d.setHours(+a[0],+a[1],0,0); return d.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}); }
function eventTime(e) { if(!e.start_time&&!e.end_time)return "Time to be confirmed"; if(e.start_time&&e.end_time)return time(e.start_time)+" – "+time(e.end_time); return time(e.start_time||e.end_time); }
function card(e) {
 const el=document.createElement("article"); el.className="calendar-event-card";
 const top=document.createElement("div"); top.className="calendar-event-top";
 const cat=document.createElement("span"); cat.className="calendar-category"; cat.textContent=e.category||"General";
 const day=document.createElement("span"); day.className="calendar-event-date"; day.textContent=fmt(e.event_date,{day:"numeric",month:"short",year:"numeric"});
 top.append(cat,day);
 const h=document.createElement("h3"); h.textContent=e.title;
 const meta=document.createElement("p"); meta.className="calendar-event-meta"; meta.textContent=eventTime(e)+(e.location?" · "+e.location:"");
 el.append(top,h,meta);
 if(e.description){const p=document.createElement("p");p.className="calendar-event-description";p.textContent=e.description;el.append(p);}
 if(admin){const actions=document.createElement("div");actions.className="calendar-event-actions";
 const edit=document.createElement("button");edit.type="button";edit.className="calendar-button calendar-button-light";edit.textContent="Edit";edit.addEventListener("click",()=>editor(e));
 const del=document.createElement("button");del.type="button";del.className="calendar-button calendar-button-danger";del.textContent="Delete";del.addEventListener("click",()=>removeEvent(e));
 actions.append(edit,del);el.append(actions);}
 return el;
}
function render() {
 $("#calendarMonthLabel").textContent=month.toLocaleDateString(undefined,{month:"long",year:"numeric"});
 const grid=$("#calendarDays");grid.innerHTML="";
 ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].forEach(x=>{const s=document.createElement("span");s.className="calendar-weekday";s.textContent=x;grid.append(s);});
 const first=new Date(month.getFullYear(),month.getMonth(),1).getDay();
 const total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
 for(let i=0;i<first;i++){const b=document.createElement("span");b.className="calendar-day calendar-day-empty";grid.append(b);}
 const today=key(new Date());
 for(let d=1;d<=total;d++){const k=key(new Date(month.getFullYear(),month.getMonth(),d));const b=document.createElement("button");b.type="button";b.className="calendar-day";b.textContent=String(d);
 if(k===today)b.classList.add("is-today");if(k===selected)b.classList.add("is-selected");if(events.some(e=>e.event_date===k))b.classList.add("has-events");
 b.addEventListener("click",()=>{selected=k;render();});grid.append(b);}
 $("#selectedDateLabel").textContent=fmt(selected);
 const chosen=events.filter(e=>e.event_date===selected);const box=$("#selectedDateEvents");box.innerHTML="";
 if(!chosen.length){const p=document.createElement("p");p.className="calendar-empty";p.textContent="No events scheduled for this day.";box.append(p);}else chosen.forEach(e=>box.append(card(e)));
 const future=events.filter(e=>e.event_date>=today).sort((a,b)=>a.event_date.localeCompare(b.event_date)).slice(0,6);const upcoming=$("#upcomingEvents");upcoming.innerHTML="";
 if(!future.length){const p=document.createElement("p");p.className="calendar-empty";p.textContent="There are no upcoming events.";upcoming.append(p);}else future.forEach(e=>upcoming.append(card(e)));
}
async function load() {msg("Loading school events…");const r=await supabaseClient.from("school_events").select(columns).order("event_date",{ascending:true}).limit(200);if(r.error)throw r.error;events=r.data||[];msg("");render();}
function editor(e) {
 editing=e?e.id:null;const f=$("#calendarEventForm");f.reset();
 $("#eventTitle").value=e?e.title:"";$("#eventDate").value=e?e.event_date:selected;
 $("#eventDescription").value=e&&e.description?e.description:"";$("#eventCategory").value=e&&e.category?e.category:"General";
 $("#eventStartTime").value=e&&e.start_time?e.start_time.slice(0,5):"";$("#eventEndTime").value=e&&e.end_time?e.end_time.slice(0,5):"";
 $("#eventLocation").value=e&&e.location?e.location:"";
 $("#calendarEditorTitle").textContent=editing?"Edit school event":"Add school event";
 $("#saveCalendarEvent").textContent=editing?"Save changes":"Create event";$("#calendarEditor").hidden=false;$("#eventTitle").focus();
}
function closeEditor(){ $("#calendarEditor").hidden=true;editing=null; }
async function save(e) {
 e.preventDefault();const payload={title:$("#eventTitle").value.trim(),event_date:$("#eventDate").value,description:$("#eventDescription").value.trim()||null,category:$("#eventCategory").value,start_time:$("#eventStartTime").value||null,end_time:$("#eventEndTime").value||null,location:$("#eventLocation").value.trim()||null};
 if(!payload.title||!payload.event_date){msg("Please enter an event title and date.","error");return;}
 if(payload.start_time&&payload.end_time&&payload.end_time<payload.start_time){msg("The end time must be after the start time.","error");return;}
 const btn=$("#saveCalendarEvent");btn.disabled=true;btn.textContent="Saving…";
 try {const r=editing?await supabaseClient.from("school_events").update(payload).eq("id",editing):await supabaseClient.from("school_events").insert(payload);if(r.error)throw r.error;
 const wasEditing=!!editing;selected=payload.event_date;const d=date(selected);month=new Date(d.getFullYear(),d.getMonth(),1);closeEditor();await load();msg(wasEditing?"Event updated successfully.":"Event created successfully.","success");
 }catch(err){console.error(err);msg(err.message||"The event could not be saved.","error");}finally{btn.disabled=false;btn.textContent=editing?"Save changes":"Create event";}
}
async function removeEvent(e) {if(!confirm('Delete "'+e.title+'" from the school calendar?'))return;try{const r=await supabaseClient.from("school_events").delete().eq("id",e.id);if(r.error)throw r.error;await load();msg("Event deleted.","success");}catch(err){console.error(err);msg(err.message||"The event could not be deleted.","error");}}
async function init() {
 try {
  const auth=await supabaseClient.auth.getUser();if(auth.error||!auth.data.user){location.href="login.html";return;}
  const p=await supabaseClient.from("profiles").select("id,role,school_id,is_active").eq("id",auth.data.user.id).maybeSingle();
  if(p.error||!p.data||p.data.is_active!==true){await supabaseClient.auth.signOut();location.href="login.html";return;}
  if(p.data.role!==role){msg("This calendar is not available for your account type.","error");return;}
  if(role==="teacher"){const t=await supabaseClient.from("teachers").select("id,is_active").eq("id",auth.data.user.id).eq("school_id",p.data.school_id).maybeSingle();if(t.error||!t.data||t.data.is_active!==true){msg("Your teacher account is inactive or unavailable.","error");return;}}
  if(role==="student"){const s=await supabaseClient.from("students").select("id,is_active").eq("user_id",auth.data.user.id).eq("school_id",p.data.school_id).maybeSingle();if(s.error||!s.data||s.data.is_active!==true){msg("Your student account is inactive or unavailable.","error");return;}}
  if(admin){$("#addCalendarEvent").hidden=false;$("#addCalendarEvent").addEventListener("click",()=>editor(null));$("#closeCalendarEditor").addEventListener("click",closeEditor);$("#cancelCalendarEvent").addEventListener("click",closeEditor);$("#calendarEventForm").addEventListener("submit",save);}
  $("#previousMonth").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);render();});
  $("#nextMonth").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);render();});
  $("#todayMonth").addEventListener("click",()=>{const d=new Date();month=new Date(d.getFullYear(),d.getMonth(),1);selected=key(d);render();});
  await load();
 }catch(err){console.error("Calendar initialisation:",err);msg(err.message||"Unable to load the school calendar.","error");}
}
init();
})();