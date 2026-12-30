function executeTransaction(db, callback) {
  return db.transaction(callback);
}

module.exports = { executeTransaction };
