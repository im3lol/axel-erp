const {parseDate}=require('./logic');
const SOURCE='Google Sheets manual';
// Header names accepted for each column (compared lower-case, trimmed, inner spaces collapsed).
const HEADERS={
  date:['date','التاريخ','month','الشهر'],
  amount:['amount','المبلغ','القيمة'],
  account:['account','acount','الحساب'],
  description:['description','item','note','notes','details','البيان','الوصف','ملاحظات']
};

function normalize(cell){
  return String(cell??'').trim().toLowerCase().replace(/\s+/g,' ');
}

function columns(header){
  const result={date:-1,amount:-1,account:-1,description:-1};
  for(const [key,list] of Object.entries(HEADERS)){
    const idx=header.findIndex(h=>list.includes(normalize(h)));
    result[key]=idx===-1?-1:idx;
  }
  if(result.date===-1||result.amount===-1){
    throw new Error('شيت المصاريف اليدوية: عمود Date أو Amount غير موجود في الصف الأول؛ لم يتم تحديث المصاريف');
  }
  return result;
}

function amountOf(value){
  if(typeof value==='number'){
    return Number.isFinite(value)?value:null;
  }
  if(typeof value!=='string') return null;
  const cleaned=value.replace(/[,\s]/g,'');
  if(cleaned==='') return null;
  const num=Number(cleaned);
  return Number.isFinite(num)?num:null;
}
// A month cell ("2026-11", "2026/11" or "11/2026") is the month's total: it is recorded on the 1st of that month.
function dateOf(value){
  const s=String(value??'').trim();
  let m=/^(\d{4})[-\/](\d{1,2})$/.exec(s);
  if(m)return m[1]+'-'+m[2].padStart(2,'0')+'-01';
  m=/^(\d{1,2})[-\/](\d{4})$/.exec(s);
  if(m)return m[2]+'-'+m[1].padStart(2,'0')+'-01';
  return parseDate(value);
}

function parse(values,{accounts}){
  if(!Array.isArray(accounts)||!accounts.length) throw new Error('Accounts array required');
  const header=values[0];
  const cols=columns(header);
  const rows=[];
  const badRows=[];
  const unknownRows=[];
  for(let i=1;i<values.length;i++){
    const row=values[i];
    const dateCell=row[cols.date];
    const amountCell=row[cols.amount];
    if((dateCell===undefined||dateCell===null||String(dateCell).trim()==='') &&
       (amountCell===undefined||amountCell===null||String(amountCell).trim()==='')){
      continue;
    }
    const date=dateOf(dateCell);
    const amount=amountOf(amountCell);
    if(date===null||amount===null){
      badRows.push(i+1);
      continue;
    }
    // A zero amount carries no money (the sheet has such filler rows).
    if(amount===0)continue;
    const accountCell=cols.account>=0?String(row[cols.account]??'').trim():'';
    const description=(cols.description>=0?String(row[cols.description]??'').trim().slice(0,2000):'')||(/^\d{4}-\d{2}-01$/.test(date)&&/^\s*\d{1,4}[-\/]\d{1,4}\s*$/.test(String(dateCell))?'مصاريف يدوية شهر '+date.slice(0,7):'');
    if(accountCell){
      const matched=accounts.find(a=>a.toLowerCase()===accountCell.toLowerCase());
      if(!matched){
        unknownRows.push(i+1);
        continue;
      }
      rows.push({
        account:matched,
        date,
        amount,
        description,
        source:SOURCE,
        sourceRow:i+1,
        split:false
      });
    }else{
      const cents=Math.round(amount*100);
      const n=accounts.length;
      const base=Math.trunc(cents/n);
      const rest=cents-base*n;
      for(let k=0;k<n;k++){
        const add=(k<Math.abs(rest)?Math.sign(rest):0);
        rows.push({
          account:accounts[k],
          date,
          amount:(base+add)/100,
          description,
          source:SOURCE,
          sourceRow:i+1,
          split:n>1
        });
      }
    }
  }
  if(badRows.length){
    const first10=badRows.slice(0,10).join('، ');
    throw new Error(`شيت المصاريف اليدوية: تاريخ أو مبلغ غير مفهوم في الصفوف ${first10}؛ لم يتم تحديث المصاريف`);
  }
  if(unknownRows.length){
    const first10=unknownRows.slice(0,10).join('، ');
    throw new Error(`شيت المصاريف اليدوية: حساب غير معروف في الصفوف ${first10} (الحسابات: ${accounts.join('، ')})؛ لم يتم تحديث المصاريف`);
  }
  return rows;
}

module.exports={parse,columns,SOURCE};
