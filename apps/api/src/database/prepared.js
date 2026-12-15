// Async parameterized query facade used by the Amazon integration while it retains its report SQL.
// There is no SQLite runtime or synchronous PostgreSQL bridge.
const client=require('./client');
function compile(input){
 let index=0;
 const sql=input.replace(/'(?:''|[^'])*'|\?/g,part=>part==='?'?'$'+(++index):part);
 return sql.replace(/\buser\b/g,'"user"');
}
function prepare(text){
 const sql=compile(text);
 return {
  all:async(...values)=>(await client.query(sql,values)).rows,
  get:async(...values)=>(await client.query(sql,values)).rows[0],
  run:async(...values)=>{
   const table=/^\s*INSERT\s+INTO\s+(\w+)/i.exec(sql)?.[1];
   const returning=table&&['rows','users','uploads','notifications','sync_runs','sync_logs'].includes(table)&&!(/\bRETURNING\b/i.test(sql));
   const result=await client.query(sql+(returning?' RETURNING id':''),values);
   return {changes:result.rowCount,lastInsertRowid:result.rows[0]?.id};
  },
 };
}
module.exports={prepare,close:client.close};
