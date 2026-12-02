"""Subconjunto compatible con `turtle` sobre el lienzo (SPEC §3.3).

`turtle` de la biblioteca estándar depende de Tk, que no existe en Pyodide.
Este módulo ofrece la parte que se usa en un primer curso con los mismos
nombres y la misma semántica (coordenadas con el origen en el centro y la y
hacia arriba, ángulos en grados en sentido antihorario, `circle` con el
centro a la izquierda de la tortuga), y dibuja con las operaciones del
lienzo. El cursor de cada tortuga viaja como una operación aparte (`tortuga`)
que la UI dibuja en una capa encima del dibujo.

Es Python puro: `make(draw, sleep)` recibe cómo dibujar (un dict por
operación) y cómo esperar (segundos), así se prueba con CPython.

No incluye eventos (onclick, onkey), sellos ni deshacer.
"""

import math
import types

ANCHO, ALTO = 400, 300

# Nombre de velocidad → valor, como en turtle.
_SPEEDS = {"fastest": 0, "fast": 10, "normal": 6, "slow": 3, "slowest": 1}


def make(draw, sleep):
    m = types.ModuleType("turtle")
    m.__doc__ = "Tortuga sobre el lienzo de 400 × 300 (subconjunto compatible con turtle)."
    S = {"tracer": True, "colormode": 1.0, "next": 0, "default": None, "screen": None}

    def num(v, nombre):
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise TypeError(f"{nombre} tiene que ser un número, no {type(v).__name__}")
        return v

    def color_of(args, nombre="color"):
        if len(args) == 1:
            c = args[0]
        elif len(args) == 3:
            c = tuple(args)
        else:
            raise TypeError(f"{nombre}: se espera un nombre de color o tres números (r, g, b)")
        if isinstance(c, str):
            return c
        if isinstance(c, (tuple, list)) and len(c) == 3:
            mode = S["colormode"]
            out = []
            for v in c:
                num(v, "cada componente del color")
                if not 0 <= v <= mode:
                    raise ValueError(f"cada componente del color va de 0 a {mode:g}")
                out.append(round(v / mode * 255))
            return "#{:02x}{:02x}{:02x}".format(*out)
        raise TypeError("el color tiene que ser un nombre (por ejemplo 'red') o una tupla (r, g, b)")

    def canvas(x, y):
        return ANCHO / 2 + x, ALTO / 2 - y

    class Turtle:
        """Una tortuga. Empieza en (0, 0), mirando al este, con la pluma baja."""

        def __init__(self, shape="classic", visible=True):
            self._id = S["next"]
            S["next"] += 1
            self._x = 0.0
            self._y = 0.0
            self._h = 0.0
            self._down = True
            self._pen = "black"
            self._fill = "black"
            self._width = 1
            self._speed = 3
            self._visible = bool(visible)
            self._poly = None
            self._shape = shape
            self._show()

        # ------------------------------------------------ internos

        def _show(self):
            x, y = canvas(self._x, self._y)
            draw({"op": "tortuga", "id": self._id, "x": x, "y": y, "angulo": -self._h, "visible": self._visible, "color": self._pen})

        def _pause(self, factor=1.0):
            if S["tracer"] and self._speed:
                sleep(0.06 / self._speed * factor)

        def _line_to(self, x, y):
            if self._down:
                x1, y1 = canvas(self._x, self._y)
                x2, y2 = canvas(x, y)
                draw({"op": "linea", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "color": self._pen, "grosor": self._width})
            self._x, self._y = float(x), float(y)
            if self._poly is not None:
                self._poly.append(canvas(self._x, self._y))

        def _move(self, x, y):
            self._line_to(x, y)
            self._show()
            self._pause()

        def _rotate(self, deg):
            self._h = (self._h + deg) % 360

        # ------------------------------------------------ movimiento

        def forward(self, distancia):
            d = num(distancia, "la distancia")
            r = math.radians(self._h)
            self._move(self._x + d * math.cos(r), self._y + d * math.sin(r))

        def backward(self, distancia):
            self.forward(-num(distancia, "la distancia"))

        def left(self, angulo):
            self._rotate(num(angulo, "el ángulo"))
            self._show()
            self._pause(0.5)

        def right(self, angulo):
            self.left(-num(angulo, "el ángulo"))

        def goto(self, x, y=None):
            if y is None:
                x, y = x
            self._move(num(x, "x"), num(y, "y"))

        def setx(self, x):
            self._move(num(x, "x"), self._y)

        def sety(self, y):
            self._move(self._x, num(y, "y"))

        def setheading(self, angulo):
            self._h = num(angulo, "el ángulo") % 360
            self._show()

        def home(self):
            self._move(0, 0)
            self.setheading(0)

        def circle(self, radius, extent=None, steps=None):
            """Círculo (o arco) con el centro `radius` unidades a la izquierda."""
            num(radius, "el radio")
            extent = 360 if extent is None else num(extent, "el arco")
            if steps is None:
                frac = abs(extent) / 360
                steps = 1 + int(min(11 + abs(radius) / 6.0, 59.0) * frac)
            w = extent / steps
            w2 = 0.5 * w
            step = 2.0 * radius * math.sin(math.radians(w2))
            if radius < 0:
                step, w, w2 = -step, -w, -w2
            self._rotate(w2)
            for _ in range(steps):
                r = math.radians(self._h)
                self._line_to(self._x + step * math.cos(r), self._y + step * math.sin(r))
                self._rotate(w)
            self._rotate(-w2)
            self._show()
            self._pause(2)

        def dot(self, size=None, *color):
            d = max(self._width + 4, 2 * self._width) if size is None else num(size, "el tamaño")
            x, y = canvas(self._x, self._y)
            draw({"op": "circulo", "x": x, "y": y, "radio": d / 2, "color": color_of(color) if color else self._pen, "relleno": True})

        def write(self, arg, move=False, align="left", font=("Arial", 8, "normal")):
            size = font[1] if isinstance(font, (tuple, list)) and len(font) > 1 else 8
            x, y = canvas(self._x, self._y)
            align = align if align in ("left", "center", "right") else "left"
            draw({"op": "texto", "x": x, "y": y, "texto": str(arg), "color": self._pen, "tamaño": num(size, "el tamaño de letra") * 1.33, "alinear": align})

        # ------------------------------------------------ estado

        def position(self):
            return (round(self._x, 10) + 0.0, round(self._y, 10) + 0.0)

        def xcor(self):
            return round(self._x, 10) + 0.0

        def ycor(self):
            return round(self._y, 10) + 0.0

        def heading(self):
            return round(self._h, 10)

        def distance(self, x, y=None):
            if y is None:
                x, y = x.position() if isinstance(x, Turtle) else x
            return math.hypot(num(x, "x") - self._x, num(y, "y") - self._y)

        def towards(self, x, y=None):
            if y is None:
                x, y = x.position() if isinstance(x, Turtle) else x
            return math.degrees(math.atan2(num(y, "y") - self._y, num(x, "x") - self._x)) % 360

        def speed(self, velocidad=None):
            if velocidad is None:
                return self._speed
            v = _SPEEDS.get(velocidad, velocidad) if isinstance(velocidad, str) else num(velocidad, "la velocidad")
            if isinstance(v, str):
                raise ValueError(f"velocidad desconocida: {velocidad!r}")
            self._speed = int(round(v)) if 0.5 < v < 10.5 else 0

        # ------------------------------------------------ pluma

        def penup(self):
            self._down = False

        def pendown(self):
            self._down = True

        def isdown(self):
            return self._down

        def pensize(self, ancho=None):
            if ancho is None:
                return self._width
            self._width = num(ancho, "el grosor")

        def pencolor(self, *args):
            if not args:
                return self._pen
            self._pen = color_of(args, "pencolor")
            self._show()

        def fillcolor(self, *args):
            if not args:
                return self._fill
            self._fill = color_of(args, "fillcolor")

        def color(self, *args):
            if not args:
                return (self._pen, self._fill)
            if len(args) == 2:
                self._pen = color_of(args[:1])
                self._fill = color_of(args[1:])
            else:
                self._pen = self._fill = color_of(args)
            self._show()

        def begin_fill(self):
            self._poly = [canvas(self._x, self._y)]

        def end_fill(self):
            if self._poly and len(self._poly) > 2:
                draw({"op": "poligono", "puntos": [[x, y] for x, y in self._poly[:2000]], "color": self._fill, "relleno": True})
                if self._down:
                    draw({"op": "poligono", "puntos": [[x, y] for x, y in self._poly[:2000]], "color": self._pen, "relleno": False, "grosor": self._width})
            self._poly = None

        def filling(self):
            return self._poly is not None

        def hideturtle(self):
            self._visible = False
            self._show()

        def showturtle(self):
            self._visible = True
            self._show()

        def isvisible(self):
            return self._visible

        def shape(self, name=None):
            if name is None:
                return self._shape
            self._shape = name

        def clear(self):
            draw({"op": "limpiar"})

        def reset(self):
            draw({"op": "limpiar"})
            self._x = self._y = self._h = 0.0
            self._down, self._pen, self._fill, self._width = True, "black", "black", 1
            self._show()

        def getscreen(self):
            return Screen()

        fd = forward
        bk = back = backward
        lt = left
        rt = right
        setpos = setposition = goto
        seth = setheading
        pos = position
        pu = up = penup
        pd = down = pendown
        width = pensize
        ht = hideturtle
        st = showturtle

    class _Screen:
        def bgcolor(self, *args):
            if args:
                draw({"op": "fondo", "color": color_of(args, "bgcolor")})

        def colormode(self, modo=None):
            if modo is None:
                return S["colormode"]
            if modo not in (1, 1.0, 255):
                raise ValueError("colormode va 1.0 o 255")
            S["colormode"] = modo

        def tracer(self, n=None, delay=None):
            if n is None:
                return int(S["tracer"])
            S["tracer"] = bool(n)

        def window_width(self):
            return ANCHO

        def window_height(self):
            return ALTO

        def setup(self, *a, **k):
            pass  # el lienzo tiene tamaño fijo

        def title(self, *a):
            pass

        def update(self):
            pass

        def mainloop(self):
            pass

        def exitonclick(self):
            pass

        def bye(self):
            pass

        def clear(self):
            draw({"op": "limpiar"})

        def turtles(self):
            return [t for t in _all if t is not None]

        done = mainloop
        clearscreen = clear

    _all = []

    def Screen():  # noqa: N802 — mismo nombre que en turtle
        if S["screen"] is None:
            S["screen"] = _Screen()
        return S["screen"]

    def pen():
        if S["default"] is None:
            S["default"] = Turtle()
        return S["default"]

    real_init = Turtle.__init__

    def init(self, *a, **k):
        real_init(self, *a, **k)
        _all.append(self)

    Turtle.__init__ = init

    m.Turtle = m.Pen = m.RawTurtle = Turtle
    m.Screen = Screen
    m.ANCHO, m.ALTO = ANCHO, ALTO
    methods = [k for k, v in vars(Turtle).items() if callable(v) and not k.startswith("_")]
    for name in methods:

        def f(*a, _name=name, **k):
            return getattr(pen(), _name)(*a, **k)

        f.__name__ = name
        f.__doc__ = getattr(Turtle, name).__doc__
        setattr(m, name, f)
    for name in [k for k, v in vars(_Screen).items() if callable(v) and not k.startswith("_")]:
        if name in ("clear",):
            continue

        def g(*a, _name=name, **k):
            return getattr(Screen(), _name)(*a, **k)

        g.__name__ = name
        setattr(m, name, g)
    return m
