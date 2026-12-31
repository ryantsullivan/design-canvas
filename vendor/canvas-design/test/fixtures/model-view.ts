// Written by the tests of engine/crates/canvas-model. With WRITE=1 they write it again.
import type { ModelView } from '../../src/model';

export const view: ModelView = {
  "lines": [
    {
      "key": "query weekly_orders",
      "sort": "query",
      "line": 4,
      "text": "query weekly_orders \"Orders by week, without the cancelled ones\"\n  SELECT date_trunc('week', day) AS week, shop, count(*) AS orders\n  FROM orders\n\n  WHERE NOT cancelled\n  GROUP BY 1, 2",
      "parts": {
        "query": {
          "name": "weekly_orders",
          "note": "Orders by week, without the cancelled ones",
          "text": "SELECT date_trunc('week', day) AS week, shop, count(*) AS orders\nFROM orders\n\nWHERE NOT cancelled\nGROUP BY 1, 2"
        }
      }
    },
    {
      "key": "command latest_stock",
      "sort": "command",
      "line": 11,
      "text": "command latest_stock \"What is on the shelves\"\n  ./fetch stock --format csv",
      "parts": {
        "command": {
          "name": "latest_stock",
          "note": "What is on the shelves",
          "text": "./fetch stock --format csv"
        }
      }
    },
    {
      "key": "table sales",
      "sort": "table",
      "line": 14,
      "text": "table Sales   from shops.sheet!Sales date:Date",
      "parts": {
        "table": {
          "name": "Sales",
          "from": "shops.sheet!Sales",
          "date": "Date"
        }
      }
    },
    {
      "key": "column sales[date]",
      "sort": "column",
      "line": 15,
      "text": "column Sales[Date] is date, day first",
      "parts": {
        "column": {
          "field": "Sales[Date]",
          "is": "date",
          "first": "day"
        }
      }
    },
    {
      "key": "column sales[revenue]",
      "sort": "column",
      "line": 16,
      "text": "column Sales[Revenue] is number, decimal comma, empty \"n/a\"",
      "parts": {
        "column": {
          "field": "Sales[Revenue]",
          "is": "number",
          "comma": true,
          "empty": [
            "n/a"
          ]
        }
      }
    },
    {
      "key": "table shops",
      "sort": "table",
      "line": 17,
      "text": "table Shops from shops.sheet!Shops",
      "parts": {
        "table": {
          "name": "Shops",
          "from": "shops.sheet!Shops"
        }
      }
    },
    {
      "key": "table targets",
      "sort": "table",
      "line": 18,
      "text": "table Targets from data/targets.csv",
      "parts": {
        "table": {
          "name": "Targets",
          "from": "data/targets.csv"
        }
      }
    },
    {
      "key": "table orders",
      "sort": "table",
      "line": 19,
      "text": "table Orders from query weekly_orders",
      "parts": {
        "table": {
          "name": "Orders",
          "from": "query weekly_orders"
        }
      }
    },
    {
      "key": "table stock",
      "sort": "table",
      "line": 20,
      "text": "table Stock from command latest_stock",
      "parts": {
        "table": {
          "name": "Stock",
          "from": "command latest_stock"
        }
      }
    },
    {
      "key": "link sales[shop] -> shops[shop]",
      "sort": "link",
      "line": 21,
      "text": "link Sales[Shop] -> Shops[Shop]",
      "parts": {
        "link": {
          "from": [
            "Sales[Shop]"
          ],
          "to": [
            "Shops[Shop]"
          ]
        }
      }
    },
    {
      "key": "link targets[shop] -> shops[shop]",
      "sort": "link",
      "line": 22,
      "text": "link Targets[Shop] -> Shops[Shop]",
      "parts": {
        "link": {
          "from": [
            "Targets[Shop]"
          ],
          "to": [
            "Shops[Shop]"
          ]
        }
      }
    },
    {
      "key": "link orders[shop] -> shops[shop]",
      "sort": "link",
      "line": 23,
      "text": "link Orders[shop] -> Shops[Shop]",
      "parts": {
        "link": {
          "from": [
            "Orders[shop]"
          ],
          "to": [
            "Shops[Shop]"
          ]
        }
      }
    },
    {
      "key": "link stock[shop] -> shops[shop]",
      "sort": "link",
      "line": 24,
      "text": "link Stock[Shop] -> Shops[Shop]",
      "parts": {
        "link": {
          "from": [
            "Stock[Shop]"
          ],
          "to": [
            "Shops[Shop]"
          ]
        }
      }
    },
    {
      "key": "link sales[week], calendar[weekday] -> rota[week], rota[day]",
      "sort": "link",
      "line": 25,
      "text": "link Sales[Week], Calendar[Weekday] -> Rota[Week], Rota[Day]",
      "parts": {
        "link": {
          "from": [
            "Sales[Week]",
            "Calendar[Weekday]"
          ],
          "to": [
            "Rota[Week]",
            "Rota[Day]"
          ]
        }
      }
    },
    {
      "key": "calendar",
      "sort": "calendar",
      "line": 27,
      "text": "calendar year:Feb week:Sunday",
      "parts": {
        "calendar": {
          "first_month": 2,
          "week_start": 6,
          "pattern": null,
          "on_or_before": false,
          "named_by_start": false,
          "seasons": []
        }
      }
    },
    {
      "key": "currency",
      "sort": "currency",
      "line": 28,
      "text": "currency EUR",
      "parts": {
        "currency": "EUR"
      }
    },
    {
      "key": "season holiday 2025-11-20",
      "sort": "season",
      "line": 29,
      "text": "season \"Holiday\" 2025-11-20 to 2025-12-31",
      "parts": {
        "season": {
          "name": "Holiday",
          "from": "2025-11-20",
          "to": "2025-12-31"
        }
      }
    },
    {
      "key": "season holiday 2026-11-20",
      "sort": "season",
      "line": 30,
      "text": "season \"Holiday\" 2026-11-20 to 2026-12-31",
      "parts": {
        "season": {
          "name": "Holiday",
          "from": "2026-11-20",
          "to": "2026-12-31"
        }
      }
    },
    {
      "key": "stages people[reached]",
      "sort": "stages",
      "line": 32,
      "text": "stages People[Reached] \"Applied\" > \"Interview\" > \"Hired\"",
      "parts": {
        "stages": {
          "field": "People[Reached]",
          "values": [
            "Applied",
            "Interview",
            "Hired"
          ]
        }
      }
    },
    {
      "key": "field tickets[days open]",
      "sort": "field",
      "line": 33,
      "text": "Tickets[Days open] = Tickets[Closed] - Tickets[Opened] note:\"Calendar days\"",
      "parts": {
        "field": {
          "name": "Tickets[Days open]",
          "is": {
            "two": [
              "-",
              {
                "field": "Tickets[Closed]"
              },
              {
                "field": "Tickets[Opened]"
              }
            ]
          },
          "note": "Calendar days"
        }
      }
    },
    {
      "key": "field tickets[band]",
      "sort": "field",
      "line": 34,
      "text": "Tickets[Band] = IF(Tickets[Days open] <= 7, \"To 7 days\", \"Over 7 days\")",
      "parts": {
        "field": {
          "name": "Tickets[Band]",
          "is": {
            "call": [
              "if",
              [
                {
                  "two": [
                    "<=",
                    {
                      "field": "Tickets[Days open]"
                    },
                    {
                      "number": "7"
                    }
                  ]
                },
                {
                  "text": "To 7 days"
                },
                {
                  "text": "Over 7 days"
                }
              ]
            ]
          }
        }
      }
    },
    {
      "key": "level shops[region]",
      "sort": "level",
      "line": 35,
      "text": "level Shops[Region] > Shops[Shop] \"Places\"",
      "parts": {
        "level": {
          "fields": [
            "Shops[Region]",
            "Shops[Shop]"
          ],
          "label": "Places"
        }
      }
    },
    {
      "key": "event new window display 2026-04-10",
      "sort": "event",
      "line": 37,
      "text": "event \"New window display\" 2026-04-10 to 2026-04-20 in \"Shop events\"",
      "parts": {
        "event": {
          "name": "New window display",
          "from": "2026-04-10",
          "to": "2026-04-20",
          "in": "Shop events"
        }
      }
    },
    {
      "key": "events promotions",
      "sort": "events",
      "line": 38,
      "text": "events \"Promotions\" Promotions[What] Promotions[From] to Promotions[To]",
      "parts": {
        "events": {
          "name": "Promotions",
          "what": "Promotions[What]",
          "from": "Promotions[From]",
          "to": "Promotions[To]"
        }
      }
    },
    {
      "key": "input price_rise",
      "sort": "input",
      "line": 40,
      "text": "input price_rise = 0 from -0.2 to 0.3 step 0.01 \"Price rise\" percent",
      "parts": {
        "input": {
          "name": "price_rise",
          "start": "0",
          "lowest": "-0.2",
          "highest": "0.3",
          "step": "0.01",
          "label": "Price rise",
          "format": {
            "kind": "percent"
          }
        }
      }
    },
    {
      "key": "scenario bold",
      "sort": "scenario",
      "line": 41,
      "text": "scenario \"Bold\" price_rise 0.1",
      "parts": {
        "scenario": {
          "name": "Bold",
          "set": [
            {
              "input": "price_rise",
              "to": "0.1"
            }
          ]
        }
      }
    },
    {
      "key": "metric revenue",
      "sort": "metric",
      "line": 44,
      "text": "revenue = SUM(Sales[Revenue])            \"Revenue\"        currency  good:up",
      "parts": {
        "metric": {
          "name": "revenue",
          "is": {
            "aggregate": {
              "what": "sum",
              "of": {
                "field": "Sales[Revenue]"
              }
            }
          },
          "label": "Revenue",
          "format": {
            "kind": "currency"
          },
          "good": "up"
        }
      }
    },
    {
      "key": "metric target",
      "sort": "metric",
      "line": 45,
      "text": "target  = SUM(Targets[Target])           \"Target\"         currency",
      "parts": {
        "metric": {
          "name": "target",
          "is": {
            "aggregate": {
              "what": "sum",
              "of": {
                "field": "Targets[Target]"
              }
            }
          },
          "label": "Target",
          "format": {
            "kind": "currency"
          }
        }
      }
    },
    {
      "key": "metric gap",
      "sort": "metric",
      "line": 46,
      "text": "gap     = revenue - target               \"Against target\" currency  good:up",
      "parts": {
        "metric": {
          "name": "gap",
          "is": {
            "two": [
              "-",
              {
                "name": "revenue"
              },
              {
                "name": "target"
              }
            ]
          },
          "label": "Against target",
          "format": {
            "kind": "currency"
          },
          "good": "up"
        }
      },
      "verified": {
        "by": "Dana",
        "on": "2026-12-30"
      }
    },
    {
      "key": "metric average_order",
      "sort": "metric",
      "line": 47,
      "text": "average_order = revenue / SUM(Sales[Orders]) \"Average order\" currency2",
      "parts": {
        "metric": {
          "name": "average_order",
          "is": {
            "two": [
              "/",
              {
                "name": "revenue"
              },
              {
                "aggregate": {
                  "what": "sum",
                  "of": {
                    "field": "Sales[Orders]"
                  }
                }
              }
            ]
          },
          "label": "Average order",
          "format": {
            "kind": "currency",
            "places": 2
          }
        }
      }
    },
    {
      "key": "metric last_year",
      "sort": "metric",
      "line": 48,
      "text": "last_year = revenue AT LAST YEAR",
      "parts": {
        "metric": {
          "name": "last_year",
          "is": {
            "at": [
              {
                "name": "revenue"
              },
              {
                "ago": {
                  "n": 1,
                  "unit": "year"
                }
              }
            ]
          }
        }
      }
    },
    {
      "key": "metric planned",
      "sort": "metric",
      "line": 49,
      "text": "planned = revenue * (1 + price_rise)",
      "parts": {
        "metric": {
          "name": "planned",
          "is": {
            "two": [
              "*",
              {
                "name": "revenue"
              },
              {
                "two": [
                  "+",
                  {
                    "number": "1"
                  },
                  {
                    "name": "price_rise"
                  }
                ]
              }
            ]
          }
        }
      }
    },
    {
      "key": "metric reached",
      "sort": "metric",
      "line": 50,
      "text": "reached = COUNT(People) REACHING People[Reached]",
      "parts": {
        "metric": {
          "name": "reached",
          "is": {
            "reaching": [
              {
                "aggregate": {
                  "what": "count",
                  "of": {
                    "name": "People"
                  }
                }
              },
              "People[Reached]"
            ]
          }
        }
      }
    },
    {
      "key": "metric open_tickets",
      "sort": "metric",
      "line": 51,
      "text": "open_tickets = COUNT(Tickets) OPEN UNTIL Tickets[Closed]",
      "parts": {
        "metric": {
          "name": "open_tickets",
          "is": {
            "open_until": [
              {
                "aggregate": {
                  "what": "count",
                  "of": {
                    "name": "Tickets"
                  }
                }
              },
              "Tickets[Closed]"
            ]
          }
        }
      }
    },
    {
      "key": "metric slow",
      "sort": "metric",
      "line": 52,
      "text": "slow = COUNT(Tickets WHERE Tickets[Band] = \"Over 7 days\")",
      "parts": {
        "metric": {
          "name": "slow",
          "is": {
            "aggregate": {
              "what": "count",
              "of": {
                "name": "Tickets"
              },
              "where": {
                "two": [
                  "=",
                  {
                    "field": "Tickets[Band]"
                  },
                  {
                    "text": "Over 7 days"
                  }
                ]
              }
            }
          }
        }
      }
    },
    {
      "key": "metric stock",
      "sort": "metric",
      "line": 53,
      "text": "stock = LAST(Stock[Units] BY Stock[Shop])",
      "parts": {
        "metric": {
          "name": "stock",
          "is": {
            "aggregate": {
              "what": "last",
              "of": {
                "field": "Stock[Units]"
              },
              "by": [
                "Stock[Shop]"
              ]
            }
          }
        }
      }
    },
    {
      "key": "check revenue where calendar[year] = 2026",
      "sort": "check",
      "line": 55,
      "text": "check revenue = 1082292 WHERE Calendar[Year] = 2026",
      "parts": {
        "check": {
          "is": {
            "name": "revenue"
          },
          "known": "1082292",
          "where": {
            "two": [
              "=",
              {
                "field": "Calendar[Year]"
              },
              {
                "number": "2026"
              }
            ]
          }
        }
      }
    },
    {
      "key": "line 65",
      "sort": "metric",
      "line": 65,
      "text": "broken = SUM("
    }
  ],
  "suggestions": [
    {
      "id": "returns",
      "author": {
        "kind": "claude",
        "name": "Claude"
      },
      "createdAt": "2026-12-30T09:05:00Z",
      "reason": "Returns were counted as sales.",
      "changes": [
        {
          "before": "target = SUM(Targets[Target]) \"Target\" currency",
          "after": "target = 5",
          "standing": "open"
        },
        {
          "after": "part = revenue SHARE OF ALL Shops",
          "standing": "open"
        }
      ],
      "moves": [
        "target",
        "gap",
        "part"
      ]
    }
  ],
  "levels": [
    [
      "Shops[Region]",
      "Shops[Shop]"
    ]
  ],
  "links": [
    {
      "from": [
        "Sales[Shop]"
      ],
      "to": [
        "Shops[Shop]"
      ]
    },
    {
      "from": [
        "Targets[Shop]"
      ],
      "to": [
        "Shops[Shop]"
      ]
    },
    {
      "from": [
        "Orders[shop]"
      ],
      "to": [
        "Shops[Shop]"
      ]
    },
    {
      "from": [
        "Stock[Shop]"
      ],
      "to": [
        "Shops[Shop]"
      ]
    },
    {
      "from": [
        "Sales[Week]",
        "Calendar[Weekday]"
      ],
      "to": [
        "Rota[Week]",
        "Rota[Day]"
      ]
    }
  ],
  "dates": [
    "Sales[Date]"
  ],
  "problems": [
    {
      "code": "syntax",
      "message": "Here a metric, a field or a number should come, and not the end.",
      "at": 13,
      "line": 65
    }
  ],
  "metrics": "table Sales from shops.sheet!Sales date:Date\ncolumn Sales[Date] is date, day first\ncolumn Sales[Revenue] is number, decimal comma, empty \"n/a\"\ntable Shops from shops.sheet!Shops\ntable Targets from data/targets.csv\ntable Orders from query weekly_orders\ntable Stock from command latest_stock\nlink Sales[Shop] -> Shops[Shop]\nlink Targets[Shop] -> Shops[Shop]\nlink Orders[shop] -> Shops[Shop]\nlink Stock[Shop] -> Shops[Shop]\nlink Sales[Week], Calendar[Weekday] -> Rota[Week], Rota[Day]\ncalendar year:Feb week:Sunday\ncurrency EUR\nseason \"Holiday\" 2025-11-20 to 2025-12-31\nseason \"Holiday\" 2026-11-20 to 2026-12-31\nstages People[Reached] \"Applied\" > \"Interview\" > \"Hired\"\nTickets[Days open] = Tickets[Closed] - Tickets[Opened] note:\"Calendar days\"\nTickets[Band] = IF(Tickets[Days open] <= 7, \"To 7 days\", \"Over 7 days\")\ninput price_rise = 0 from -0.2 to 0.3 step 0.01 \"Price rise\" percent\nscenario \"Bold\" price_rise 0.1\nrevenue = SUM(Sales[Revenue]) \"Revenue\" currency good:up\ntarget = SUM(Targets[Target]) \"Target\" currency\ngap = revenue - target \"Against target\" currency good:up\naverage_order = revenue / SUM(Sales[Orders]) \"Average order\" currency2\nlast_year = revenue AT LAST YEAR\nplanned = revenue * (1 + price_rise)\nreached = COUNT(People) REACHING People[Reached]\nopen_tickets = COUNT(Tickets) OPEN UNTIL Tickets[Closed]\nslow = COUNT(Tickets WHERE Tickets[Band] = \"Over 7 days\")\nstock = LAST(Stock[Units] BY Stock[Shop])\ncheck revenue = 1082292 WHERE Calendar[Year] = 2026\n"
};
