module.exports = ({store,fail}) => ({
  'GET /api/notifications': req => {
    const after=Number(req.query.get('after') || 0);
    if(!Number.isSafeInteger(after)||after<0)throw fail(400,'معرّف إشعار غير صالح');
    const rows=store.db.prepare('SELECT n.id,n.at,n.account,n.kind,n.title,n.detail,(r.notification_id IS NOT NULL) AS is_read FROM notifications n LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=? WHERE n.id>? ORDER BY n.id DESC LIMIT 100').all(req.user.id,after);
    const unread=store.db.prepare('SELECT COUNT(*) n FROM notifications n WHERE NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.user_id=?)').get(req.user.id).n;
    return {rows:rows.map(row=>({...row,detail:JSON.parse(row.detail),is_read:!!row.is_read})),unread,latestId:store.db.prepare('SELECT COALESCE(MAX(id),0) id FROM notifications').get().id};
  },
  'POST /api/notifications/read': (req,body) => {
    const id=Number(body.id);
    if(!Number.isSafeInteger(id)||id<0)throw fail(400,'معرّف إشعار غير صالح');
    if(body.all===true)store.db.prepare('INSERT OR IGNORE INTO notification_reads(user_id,notification_id) SELECT ?,id FROM notifications WHERE id<=?').run(req.user.id,id);
    else {
      if(!store.db.prepare('SELECT 1 FROM notifications WHERE id=?').get(id))throw fail(404,'الإشعار غير موجود');
      store.db.prepare('INSERT OR IGNORE INTO notification_reads VALUES (?,?)').run(req.user.id,id);
    }
    return {ok:true};
  },
});
