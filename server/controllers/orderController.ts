import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import { inngest } from "../inngest/inngest.js";

// create order

export const createOrder = async (req: Request, res: Response) => {
  const { items, shippingAddress, paymentMethod } = req.body;

  if (!items || items.length === 0) {
    return res.status(400).json({ message: "items not found" });
  }

  const productIds = items.map((i: any) => i.product);

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
  });

  const productMap: Record<string, (typeof products)[0]> = {};

  products.forEach((p: any) => (productMap[p.id] = p));

  for (const item of items) {
    const product = productMap[item.product];

    if (!product || (product.stock ?? 0) < item.quantity) {
      return res.status(404).json({ message: " product out of stock" });
    }
  }

  const orderItems = items.map((item: any) => {
    const dbProduct = productMap[item.product];
    if (!dbProduct) throw new Error(`Product ${item.product} not found`);
    return {
      product: dbProduct.id,
      name: dbProduct.name,
      image: dbProduct.image,
      price: dbProduct.price,
      quantity: item.quantity,
      unit: dbProduct.unit,
    };
  });
  const subtotal = orderItems.reduce(
    (sum: number, item: any) => sum + item.price * item.quantity,
    0,
  );
  const deliveryFee = subtotal > 1500 ? 0 : 150;
  const tax = Math.round(subtotal + 0.08 * 100) / 100;
  const total = Math.round((subtotal + deliveryFee + tax) * 100) / 100;

  const order = await prisma.order.create({
    data: {
      userId: req.user!.id,
      items: orderItems,
      shippingAddress,
      paymentMethod,
      subtotal,
      deliveryFee,
      total,
      tax,
      statusHistory: [
        {
          status: "placed",
          note: "Order placed successfully",
          timestamp: new Date(),
        },
      ],
    },
  });

  if (paymentMethod === "card") {
    //payment url
  }
  res.json({ order });

  //decress the stock
  for (const item of orderItems) {
    await prisma.order.update({
      where: { id: item.product },
      data: { stock: { decrement: item.quantity } },
    });
  }
  //SEND STOCK UPDATE EVENST FOR THE EATCH PRODUCT
  for (const item of orderItems) {
    await inngest.send({
      name: "inventory/stock.updated",
      data: {
        productId: item.product,
      },
    });
  }
  await inngest.send({ name: "order/placed", data: { orderId: order.id } });
};

export const getUserOrders = async (req: Request, res: Response) => {
  const { status } = req.query;

  const where: any = {
    userId: req.user!.id,
    NOT: [{ PaymentMethod: "card", isPaid: false }],
  };
  if (status && status !== "all") {
    where.status = status;
  }

  const orders = await prisma.order.findMany({
    where,
    include: { deliveryPartner: { select: { name: true, phone: true } } },
    orderBy: { createdAt: "desc" },
  });

  res.json({ orders });
};

export const getOrder = async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, userId: req.user!.id },
    include: {
      deliveryPartner: {
        select: { name: true, phone: true, avater: true, vehicleType: true },
      },
    },
  });
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  res.json({ order });
};

export const updateOrderStatus = async (req: Request, res: Response) => {
  const { status, note } = req.body;

  const order = await prisma.order.findUnique({
    where: { id: req.params.id as string },
  });
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  const history = (
    Array.isArray(order.statusHistory) ? order.statusHistory : []
  ) as any[];
  history.push({
    status,
    note: note || `Order ${status.toLowerCase()}`,
    timeStamp: new Date(),
  });

  const updateStatus = await prisma.order.update({
    where: { id: req.params.id as string },
    data: { status, statusHistory: history },
  });
  res.json({ order: updateStatus });
};

export const getAllOrders = async (req: Request, res: Response) => {
  const orders = await prisma.order.findMany({
    where: { NOT: [{ paymentMethod: "card", isPaid: false }] },
    include: {
      user: { select: { name: true, email: true } },
      deliveryPartner: { select: { name: true, phone: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!orders) {
    return res.status(404).json({ message: "Order not found" });
  }
  res.json({ orders });
};
export const getOrderLocation = async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, userId: req.user!.id },
    select: { liveLocation: true, status: true },
  });
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  res.json({ liveLocation: order.liveLocation, status: order.status });
};
