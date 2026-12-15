const service=require('./service');
module.exports={'GET /api/product-costs/:asin':service.read,'POST /api/product-costs/:asin':service.save};
