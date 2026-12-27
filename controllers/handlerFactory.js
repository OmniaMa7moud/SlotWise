const { Model } = require("mongoose");
const AppError = require("../utils/appError");
const catchAsynch = require("../utils/catchAsynch");
const APIFeatures = require("../utils/APIFeatures");

// const ownershipCheck = async (ownerCheck, Doc, user, next) => {
//   const isOwner = await ownerCheck(Doc, user);

//   if (!isOwner) {
//     return next(new AppError("You are not authorized to perform this action!", 403));
//   }
// };

exports.createOne = (Model, buildData = (req) => req.body) =>
  catchAsynch(async (req, res, next) => {
    const data = await buildData(req, res, next);

    const doc = await Model.create(data);
    if (!doc) {
      return new AppError("Can't create new Doc", 404);
    }
    res.status(201).json({ status: "Success", data: doc });
  });

exports.getAll = (Model, filter) =>
  catchAsynch(async (req, res, next) => {
    const features = new APIFeatures(Model.find(filter), req.query)
      .filter()
      .sort()
      .limitFields()
      .paginate();

    const allDocs = await features.mongooseQuery;

    res.status(200).json({
      status: "success",
      requestedAt: req.requestTime,
      results: allDocs.length,
      data: allDocs,
    });
  });

exports.activate = (Model, ownerCheck) =>
  catchAsynch(async (req, res, next) => {
    let query = Model.findById(req.params.id);
    const Doc = await query;

    if (!Doc) {
      return next(new AppError("No Doc Found for that ID !", 404));
    }
    // Optional ownership validation
    if (ownerCheck) {
      const isOwner = await ownerCheck(Doc, req.user);

      if (!isOwner) {
        return next(new AppError("You are not authorized to perform this action!", 403));
      }
    }
    if (Doc.isActive) {
      return next(new AppError("The ID is already activated !", 403));
    }
    Doc.isActive = true;
    await Doc.save();

    res.status(200).json({
      status: "success",
      data: Doc,
    });
  });

exports.deActivate = (Model, ownerCheck) =>
  catchAsynch(async (req, res, next) => {
    let query = Model.findById(req.params.id);
    const Doc = await query;

    if (!Doc) {
      return next(new AppError("No Doc Found for that ID !", 404));
    }

    // Optional ownership validation
    if (ownerCheck) {
      const isOwner = await ownerCheck(Doc, req.user);

      if (!isOwner) {
        return next(new AppError("You are not authorized to perform this action!", 403));
      }
    }

    if (!Doc.isActive) {
      return next(new AppError("The ID is already activated !", 403));
    }
    Doc.isActive = false;
    await Doc.save();

    res.status(200).json({
      status: "success",
      data: Doc,
    });
  });

exports.getOne = (Model, ownerCheck, popOptions) =>
  catchAsynch(async (req, res, next) => {
    // INP Note: further task: make handlerFactory to make population optional
    let query = Model.findById(req.params.id);

    if (popOptions) query = query.populate("owner");

    const Doc = await query;

    if (!Doc) {
      return next(new AppError("No Doc Found for that ID !", 404));
    }

    // Optional ownership validation
    if (ownerCheck) {
      const isOwner = await ownerCheck(Doc, req.user);

      if (!isOwner) {
        return next(new AppError("You are not authorized to perform this action!", 403));
      }
    }
    // to be maintained
    // if (Doc.owner) {
    //   if (req.user && !(Doc.owner._id.toString() === req.user._id.toString())) {
    //     return next(new AppError("Wrong Owner please log in and try again !", 403));
    //   }
    // }

    res.status(200).json({
      status: "success",
      data: Doc,
    });
  });

exports.updateOne = (Model, ownerCheck) =>
  catchAsynch(async (req, res, next) => {
    const updatedDoc = await Model.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });

    if (!updatedDoc) {
      return next(new AppError("No Doc Found for that ID !", 404));
    }
    // Optional ownership validation
    if (ownerCheck) {
      const isOwner = await ownerCheck(updatedDoc, req.user);

      if (!isOwner) {
        return next(new AppError("You are not authorized to perform this action!", 403));
      }
    }
    res.status(200).json({
      status: "success",
      data: { updatedDoc },
    });
  });
