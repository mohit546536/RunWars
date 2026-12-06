import { Request, Response, NextFunction } from 'express';
import { ZodType, ZodError } from 'zod';

export interface ValidationSchema {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Reusable Zod Request Validation Middleware
 */
export const validateRequest = (schema: ValidationSchema) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (schema.body) {
        req.body = await schema.body.parseAsync(req.body);
      }
      if (schema.query) {
        req.query = (await schema.query.parseAsync(req.query)) as any;
      }
      if (schema.params) {
        req.params = (await schema.params.parseAsync(req.params)) as any;
      }
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const errorMessages = (error.issues || []).map((issue: any) => ({
          field: Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path || ''),
          message: issue.message,
        }));
        res.status(400).json({
          success: false,
          message: 'Invalid request data.',
          errors: errorMessages,
        });
        return;
      }
      next(error);
    }
  };
};
