---
expect:
  path: string
---

{
 "path": "{{input.path}}",
 "title": "Onboarding",
 "kit": "starter",
 "mode": "auto",
 "count": 7,
 "items": [
  {
   "id": "offer",
   "type": "shape",
   "shape": "rounded",
   "text": "Offer accepted",
   "x": 0,
   "y": 0,
   "width": 200,
   "height": 100
  },
  {
   "id": "laptop",
   "type": "shape",
   "shape": "rectangle",
   "text": "Order a laptop",
   "x": 280,
   "y": 0,
   "width": 200,
   "height": 100
  },
  {
   "id": "desk",
   "type": "shape",
   "shape": "rectangle",
   "text": "Set up a desk",
   "x": 560,
   "y": 0,
   "width": 200,
   "height": 100
  },
  {
   "id": "first-day",
   "type": "shape",
   "shape": "rounded",
   "text": "First day",
   "x": 840,
   "y": 0,
   "width": 200,
   "height": 100
  },
  {
   "id": "offer-to-laptop",
   "type": "arrow",
   "from": {
    "item": "offer"
   },
   "to": {
    "item": "laptop"
   }
  },
  {
   "id": "laptop-to-desk",
   "type": "arrow",
   "from": {
    "item": "laptop"
   },
   "to": {
    "item": "desk"
   }
  },
  {
   "id": "desk-to-first-day",
   "type": "arrow",
   "from": {
    "item": "desk"
   },
   "to": {
    "item": "first-day"
   }
  }
 ],
 "comments": {
  "open": 0,
  "for_you": 0
 },
 "suggestions": [],
 "problems": [],
 "created": false,
 "link": "http://127.0.0.1:4420/?token=5b1e8d2f4a7c9036&doc=board%3A{{input.path}}"
}
