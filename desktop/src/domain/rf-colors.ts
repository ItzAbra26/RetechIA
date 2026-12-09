export const RF_COLOR_STOPS = [
  { value: -100, color: "#eef2f7" },
  { value: -85, color: "#d8e5fa" },
  { value: -70, color: "#93b8ed" },
  { value: -55, color: "#5088d8" },
  { value: -40, color: "#2d5daf" },
  { value: -30, color: "#1c4085" },
];
export function rssiColor(value:number):string {
  const v=Math.max(-100,Math.min(-30,value));
  const index=RF_COLOR_STOPS.findIndex(stop=>stop.value>=v);
  if(index<=0)return RF_COLOR_STOPS[0].color;
  const a=RF_COLOR_STOPS[index-1],b=RF_COLOR_STOPS[index],t=(v-a.value)/(b.value-a.value);
  const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  return "#"+rgb(a.color).map((n,i)=>Math.round(n+(rgb(b.color)[i]-n)*t).toString(16).padStart(2,"0")).join("");
}
