import express from "express";
import pool from "../db/pool.js";
import { resourceValidators } from "../validators/resource.validators.js";
import { validationResult } from "express-validator";
import timestamp from "../utils/timestamp.js";
import { logEvent } from "../services/log.service.js";

const router = express.Router();

// POST /api/resources -> create (minimal) + duplicate check
router.post("/", resourceValidators, async (req, res) => {
  // 1. Validate input (Express-validator)
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      ok: false,
      errors: errors.array().map((e) => ({ field: e.path, msg: e.msg })),
    });
  }

  // Temp ID for the actor
  const actorUserId = null;

  // 2. Read values from request body
  const {
    action = "",
    resourceName = "",
    resourceDescription = "",
    resourceAvailable = false,
    resourcePrice = 0,
    resourcePriceUnit = "",
  } = req.body;

  // Log to terminal for debugging
  console.log(`[${timestamp()}] POST /api/resources - Action: ${action}, Name: ${resourceName}`);

  if (action !== "create") {
    return res
      .status(400)
      .json({ ok: false, error: "Only create is implemented right now" });
  }

  try {
    // 3. MANUAL DUPLICATE CHECK
    // We check if the name exists before trying to insert.
    const checkResult = await pool.query(
      "SELECT id FROM resources WHERE name = $1",
      [resourceName]
    );

    if (checkResult.rows.length > 0) {
      // Add log event for the blocked attempt
      await logEvent({
        actorUserId,
        message: `RESOURCE_CREATE_BLOCKED_DUPLICATE: name="${resourceName}" (409)`,
        entityType: "resource",
        entityId: null,
      });

      // Send 409 Conflict back to form.js
      return res.status(409).json({
        ok: false,
        error: "Duplicate resourceName",
        details: `A resource named "${resourceName}" already exists.`,
      });
    }

    // 4. INSERT RESOURCE
    const insertSql = `
      INSERT INTO resources (name, description, available, price, price_unit)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, name, description, available, price, price_unit, created_at
    `;

    const params = [
      resourceName,
      resourceDescription,
      Boolean(resourceAvailable),
      Number(resourcePrice),
      resourcePriceUnit,
    ];
    
    const { rows } = await pool.query(insertSql, params);

    // 5. SUCCESS LOG EVENT
    const resourceId = rows[0].id;
    await logEvent({
      actorUserId,
      message: `RESOURCE_CREATED: name="${resourceName}", price=${resourcePrice}, unit="${resourcePriceUnit}"`,
      entityType: "resource",
      entityId: resourceId,
    });

    // Send 201 Created back to form.js
    return res.status(201).json({ ok: true, data: rows[0] });

  } catch (err) {
    // 6. CATCH UNEXPECTED ERRORS
    // (Database connection issues, etc.)
    console.error("DB insert failed:", err);
    return res.status(500).json({ ok: false, error: "Database error" });
  }
});

export default router;