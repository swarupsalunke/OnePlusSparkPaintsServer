const Product = require("../../models/superadmin/Product");
const ProductAttribute = require("../../models/superadmin/ProductAttribute");

const SUPPORTED_ATTRIBUTE_TYPES = new Set([
  "category",
  "subcategory",
  "company",
  "group",
  "packingSize",
]);

const getUniqueValues = (values) => {
  const uniqueValues = new Map();

  values.forEach((value) => {
    const trimmedValue = String(value || "").trim();

    if (trimmedValue && !uniqueValues.has(trimmedValue.toLowerCase())) {
      uniqueValues.set(trimmedValue.toLowerCase(), trimmedValue);
    }
  });

  return [...uniqueValues.values()].sort((left, right) =>
    left.localeCompare(right)
  );
};

const getProductAttributes = async (req, res) => {
  try {
    const [
      savedAttributes,
      productCategories,
      productSubCategories,
      productGroups,
      productCompanies,
      productBrands,
      productPackingSizes,
    ] = await Promise.all([
      ProductAttribute.find().lean(),
      Product.distinct("category"),
      Product.find({
        subCategory: { $exists: true, $ne: "" },
      })
        .select("category subCategory")
        .lean(),
      Product.distinct("group"),
      Product.distinct("company"),
      Product.distinct("brand"),
      Product.distinct("packingSize"),
    ]);

    const subCategoryOptions = new Map();
    const addSubCategory = (value, parentCategory) => {
      const trimmedValue = String(value || "").trim();
      const trimmedParentCategory = String(parentCategory || "").trim();

      if (!trimmedValue) {
        return;
      }

      const key = `${trimmedParentCategory.toLowerCase()}\u0000${trimmedValue.toLowerCase()}`;
      if (!subCategoryOptions.has(key)) {
        subCategoryOptions.set(key, {
          value: trimmedValue,
          parentCategory: trimmedParentCategory,
        });
      }
    };

    productSubCategories.forEach((product) => {
      addSubCategory(product.subCategory, product.category);
    });

    savedAttributes
      .filter((attribute) => attribute.type === "subcategory")
      .forEach((attribute) => {
        addSubCategory(attribute.value, attribute.parentCategory);
      });

    const companyNames = [
      ...productCompanies,
      ...productBrands,
      ...savedAttributes
        .filter((attribute) => attribute.type === "company")
        .map((attribute) => attribute.value),
    ];

    return res.status(200).json({
      success: true,
      attributes: {
        categories: getUniqueValues([
          ...productCategories,
          ...savedAttributes
            .filter((attribute) => attribute.type === "category")
            .map((attribute) => attribute.value),
        ]),
        subCategories: [...subCategoryOptions.values()].sort((left, right) =>
          left.value.localeCompare(right.value)
        ),
        companies: getUniqueValues(companyNames),
        groups: getUniqueValues([
          ...productGroups,
          ...savedAttributes
            .filter((attribute) => attribute.type === "group")
            .map((attribute) => attribute.value),
        ]),
        packingSizes: getUniqueValues([
          ...productPackingSizes,
          ...savedAttributes
            .filter((attribute) => attribute.type === "packingSize")
            .map((attribute) => attribute.value),
        ]),
      },
    });
  } catch (error) {
    console.error("Get product attributes error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch product attributes",
    });
  }
};

const createProductAttribute = async (req, res) => {
  try {
    const type = String(req.body.type || "").trim();
    const value = String(req.body.value || "").trim();
    const parentCategory =
      type === "subcategory"
        ? String(req.body.parentCategory || "").trim()
        : "";

    if (
      !SUPPORTED_ATTRIBUTE_TYPES.has(type) ||
      !value ||
      (type === "subcategory" && !parentCategory)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a supported attribute type and value; subcategories also require a parent category.",
      });
    }

    const normalizedValue = value.toLowerCase();
    const normalizedParentCategory = parentCategory.toLowerCase();
    const existingAttribute = await ProductAttribute.findOne({
      type,
      normalizedValue,
      normalizedParentCategory,
    });

    if (existingAttribute) {
      return res.status(409).json({
        success: false,
        message: "This product option already exists",
      });
    }

    const attribute = await ProductAttribute.create({
      type,
      value,
      normalizedValue,
      parentCategory,
      normalizedParentCategory,
    });

    return res.status(201).json({
      success: true,
      message: "Product option created successfully",
      attribute: {
        type: attribute.type,
        value: attribute.value,
        parentCategory: attribute.parentCategory,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This product option already exists",
      });
    }

    console.error("Create product attribute error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create product option",
    });
  }
};

module.exports = {
  getProductAttributes,
  createProductAttribute,
};
