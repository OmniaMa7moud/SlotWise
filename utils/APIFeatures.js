class APIFeatures {
  constructor(mongooseQuery, apiQuery) {
    this.mongooseQuery = mongooseQuery;
    this.apiQuery = apiQuery;
  }

  filter() {
    // 1- Filtering
    // const queryObj = req.query; // Wrong: queryObj is a reference so any change to req.query will affect queryObj
    const queryObj = { ...this.apiQuery }; // {}: creates new object + '...': copies all key:value paires as it is
    const excludedFields = ["page", "sort", "limit", "fields"];
    excludedFields.forEach((el) => delete queryObj[el]);

    // Advanced Filtering
    //{ difficulty: 'easy', duration: { gte: '5' } } // req.query
    //{ difficulty: 'easy', duration: { $gte: 5 } } // MongoDB
    let queryStr = JSON.stringify(queryObj);
    queryStr = queryStr.replace(/\b(gte|gt|lte|lt)\b/g, (match) => `$${match}`);

    // Use this query string shape so that we use req.query object inside find()
    this.mongooseQuery = this.mongooseQuery.find(JSON.parse(queryStr));

    return this;
  }

  sort() {
    // 2- Sorting
    // sort=-price,ratingsAverage --> API query
    // query.sort('price ratingsAverage')
    if (this.apiQuery.sort) {
      const sortBy = this.apiQuery.sort.split(",").join(" ");
      this.mongooseQuery = this.mongooseQuery.sort(sortBy);
    } else {
      this.mongooseQuery = this.mongooseQuery.sort("-createdAt");
    }
    return this;
  }

  limitFields() {
    // 3- Field Limiting
    // fields=name,duration,price --> API query
    // query.select('name duration price')
    if (this.apiQuery.fields) {
      const fields = this.apiQuery.fields.split(",").join(" ");
      this.mongooseQuery = this.mongooseQuery.select(fields);
    } else {
      this.mongooseQuery = this.mongooseQuery.select("-__v"); // Exclude __v
    }
    return this;
  }

  paginate() {
    // 4- Pagination
    // page=2&limit=50 --> API
    // skip first 50 elements to get second ones to page

    const page = this.apiQuery.page * 1 || 1;
    const limit = this.apiQuery.limit * 1 || 100;
    const skip = (page - 1) * limit;

    this.mongooseQuery = this.mongooseQuery.skip(skip).limit(limit);

    return this;
  }
}
module.exports = APIFeatures;
