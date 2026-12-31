const connectionCounts = new Map();

const setSalesExecutiveConnection = (salesExecutiveId, connected) => {
  const id = String(salesExecutiveId);
  const count = connectionCounts.get(id) || 0;
  if (connected) connectionCounts.set(id, count + 1);
  else if (count <= 1) connectionCounts.delete(id);
  else connectionCounts.set(id, count - 1);
};

const isSalesExecutiveConnected = (salesExecutiveId) =>
  (connectionCounts.get(String(salesExecutiveId)) || 0) > 0;

module.exports = {
  isSalesExecutiveConnected,
  setSalesExecutiveConnection,
};
