#!/usr/bin/env python3
"""Corpus sintético de round-trip (SPEC §6.3).

Genera programas al estilo de los ejercicios de un primer curso de
programación: ~40 familias de ejercicios (sumas, búsquedas, menús, cadenas,
diccionarios, el módulo `lienzo`...), cada una con variantes de estructura, y
encima variación de estilo: comillas, sangría de 2/4/tab, `+=` o `x = x + 1`,
cuatro formas de imprimir, comentarios propios y al final de línea, espaciado
de alumno (`x=1`), `main()` con guarda, borradores y construcciones fuera del
subconjunto (que quedan como bloques opacos).

NO reemplaza al corpus de ejercicios reales del curso que pide §6.3: sirve
para cubrir la variedad de formas, no para medir qué escriben los alumnos.

    python3 tools/gencorpus.py            # (re)genera test/corpus/sintetico/
    python3 tools/gencorpus.py --check    # verifica que lo commiteado coincide
    python3 tools/gencorpus.py --run      # además ejecuta cada programa en CPython

Es determinístico (semilla fija): el mismo comando produce los mismos bytes.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import os
import random
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test" / "corpus" / "sintetico"
COUNT = 300
SEED = 20261202

# ------------------------------------------------------------------ estilo


class Style:
    """Hábitos de quien escribe el programa (uno por programa)."""

    def __init__(self, r: random.Random):
        self.r = r
        self.q = '"' if r.random() < 0.75 else "'"
        self.ind = r.choices(["    ", "  ", "\t"], [88, 9, 3])[0]
        self.gap = r.choice([1, 2, 2, 2])
        self.aug = r.random() < 0.7
        self.fmt = r.choices(["f", "comma", "concat", "format"], [45, 35, 12, 8])[0]
        self.cd = r.choice([0.0, 0.15, 0.3, 0.5])  # densidad de comentarios
        self.tight = r.random() < 0.08
        self.main = r.random() < 0.15

    def s(self, text: str) -> str:
        q = self.q if self.q not in text else ('"' if self.q == "'" else "'")
        return q + text.replace("\\", "\\\\").replace("\n", "\\n") + q


class E:
    """Expresión dentro de un print; `num` dice si hace falta str() al concatenar."""

    def __init__(self, code: str, num: bool = True):
        self.code, self.num = code, num


class Out:
    def __init__(self, st: Style):
        self.st = st
        self.r = st.r
        self.lines: list[str] = []
        self.lvl = 0

    def __call__(self, line: str, c: str | None = None):
        if self.st.tight and " = " in line and line.count("=") == 1 and self.r.random() < 0.5:
            line = line.replace(" = ", "=")
        if c and self.r.random() < self.st.cd:
            line += f"  # {c}"
        self.lines.append(self.st.ind * self.lvl + line)

    def note(self, text: str, p: float = 1.0):
        """Comentario en línea propia (según la densidad de comentarios)."""
        if self.r.random() < self.st.cd * p * 1.5:
            self.lines.append(self.st.ind * self.lvl + "# " + text)

    def blank(self, n: int = 1):
        if self.lvl == 0:
            self.lines.extend([""] * n)
        elif self.lines and self.lines[-1]:
            self.lines.append("")

    @contextmanager
    def block(self, header: str, c: str | None = None):
        self(header + ":", c)
        self.lvl += 1
        n = len(self.lines)
        yield
        if len(self.lines) == n:
            self("pass")
        self.lvl -= 1

    @contextmanager
    def defn(self, header: str, doc: str | None = None):
        """Una función de nivel de módulo (con las líneas en blanco del estilo)."""
        if self.lvl == 0 and self.lines and self.lines[-1]:
            self.blank(self.st.gap)
        with self.block("def " + header):
            if doc and self.r.random() < 0.45:
                self(f'"""{doc}"""')
            yield
        if self.lvl == 0:
            self.blank(self.st.gap)

    def say(self, *parts: str | E, end: str | None = None):
        st = self.st
        tail = f", end={st.s(end)}" if end is not None else ""
        if not any(isinstance(p, E) for p in parts):
            self(f"print({st.s(''.join(parts))}{tail})")
            return
        fmt = st.fmt
        if fmt == "f" and any(st.q in p.code or "'" in p.code or '"' in p.code for p in parts if isinstance(p, E)):
            fmt = "comma"
        if fmt == "f":
            body = "".join(f"{{{p.code}}}" if isinstance(p, E) else p.replace("{", "{{").replace("}", "}}") for p in parts)
            self(f"print(f{st.s(body)}{tail})")
        elif fmt == "format":
            body = "".join("{}" if isinstance(p, E) else p.replace("{", "{{").replace("}", "}}") for p in parts)
            args = ", ".join(p.code for p in parts if isinstance(p, E))
            self(f"print({st.s(body)}.format({args}){tail})")
        elif fmt == "concat":
            terms = []
            for p in parts:
                if isinstance(p, E):
                    terms.append(f"str({p.code})" if p.num else p.code)
                elif p:
                    terms.append(st.s(p))
            self(f"print({' + '.join(terms)}{tail})")
        else:
            args = []
            for p in parts:
                if isinstance(p, E):
                    args.append(p.code)
                elif p.strip():
                    args.append(st.s(p.strip()))
            self(f"print({', '.join(args)}{tail})")

    def inc(self, var: str, expr: str = "1", op: str = "+", c: str | None = None):
        if self.st.aug:
            self(f"{var} {op}= {expr}", c)
        else:
            self(f"{var} = {var} {op} {expr}", c)

    def ask(self, var: str, prompt: str, conv: str | None = "int"):
        call = f"input({self.st.s(prompt)})"
        self(f"{var} = {conv}({call})" if conv else f"{var} = {call}")

    def text(self) -> str:
        while self.lines and not self.lines[-1]:
            self.lines.pop()
        return "\n".join(self.lines) + "\n"


# ------------------------------------------------------------------ nombres

POOLS = {
    "lista": ["numeros", "valores", "notas", "datos", "lista", "nums", "edades", "precios", "medidas"],
    "acum": ["total", "suma", "acumulado", "acum", "resultado"],
    "cont": ["contador", "cont", "cantidad", "veces", "n_items"],
    "elem": ["n", "x", "num", "valor", "elemento", "dato"],
    "idx": ["i", "j", "k", "pos", "indice"],
    "texto": ["texto", "frase", "palabra", "cadena", "oracion"],
    "letra": ["letra", "c", "caracter", "ch"],
    "nombre": ["nombre", "persona", "alumno", "usuario"],
}


def pick(r: random.Random, role: str) -> str:
    return r.choice(POOLS[role])


def ints(r: random.Random, n: int, lo: int = 1, hi: int = 99) -> str:
    return "[" + ", ".join(str(r.randint(lo, hi)) for _ in range(n)) + "]"


# ------------------------------------------------------------------ familias
#
# Cada familia escribe un programa en `o` y devuelve la entrada estándar con
# la que se lo ejecuta en la verificación (o None: no lee nada).

FAMILIES: list = []


def family(title: str, inputs: list[str] | None = None):
    def deco(f):
        FAMILIES.append((f.__name__, title, f, inputs))
        return f

    return deco


@family("Suma de los elementos de una lista")
def suma_lista(o: Out, r: random.Random):
    L, A, x = pick(r, "lista"), pick(r, "acum"), pick(r, "elem")
    v = r.randrange(4)
    if v == 3:
        with o.defn(f"sumar({L})", "Devuelve la suma de los elementos."):
            o(f"{A} = 0")
            with o.block(f"for {x} in {L}"):
                o.inc(A, x)
            o(f"return {A}")
        o(f"{L} = {ints(r, r.randint(4, 9))}")
        o.say("La suma es ", E(f"sumar({L})"))
        return
    o(f"{L} = {ints(r, r.randint(4, 9))}")
    o(f"{A} = 0", "acumulador")
    if v == 0:
        with o.block(f"for {x} in {L}"):
            o.inc(A, x)
    elif v == 1:
        with o.block(f"for i in range(len({L}))"):
            o.inc(A, f"{L}[i]")
    else:
        o("i = 0")
        with o.block(f"while i < len({L})"):
            o.inc(A, f"{L}[i]")
            o.inc("i")
    o.blank()
    o.say("La suma es ", E(A))
    if r.random() < 0.5:
        o(f"promedio = {A} / len({L})")
        o.say("El promedio es ", E("round(promedio, 2)" if r.random() < 0.5 else "promedio"))


@family("Promedio de números ingresados", ["4", "5", "3", "8", "2", "0"])
def promedio_input(o: Out, r: random.Random):
    A, C = pick(r, "acum"), pick(r, "cont")
    if r.random() < 0.5:
        o.ask("cantidad", "¿Cuántos números vas a ingresar? ")
        o(f"{A} = 0")
        with o.block("for i in range(cantidad)"):
            o.ask("n", "Número: ", r.choice(["int", "float"]))
            o.inc(A, "n")
        with o.block("if cantidad > 0"):
            o.say("Promedio: ", E(f"{A} / cantidad"))
        with o.block("else"):
            o.say("No ingresaste números.")
    else:
        stop = r.choice(["0", "-1"])
        o.note(f"se lee hasta que se ingrese {stop}")
        o(f"{A} = 0")
        o(f"{C} = 0")
        o.ask("n", f"Número ({stop} para terminar): ")
        with o.block(f"while n != {stop}"):
            o.inc(A, "n")
            o.inc(C)
            o.ask("n", f"Número ({stop} para terminar): ")
        with o.block(f"if {C} == 0"):
            o.say("No hay números.")
        with o.block("else"):
            o.say("El promedio es ", E(f"{A} / {C}"))


@family("Máximo y mínimo de una lista")
def maximo(o: Out, r: random.Random):
    L, x = pick(r, "lista"), pick(r, "elem")
    o(f"{L} = {ints(r, r.randint(5, 10), -20, 80)}")
    v = r.randrange(3)
    if v == 0:
        o(f"mayor = {L}[0]")
        o(f"menor = {L}[0]")
        with o.block(f"for {x} in {L}"):
            with o.block(f"if {x} > mayor"):
                o(f"mayor = {x}")
            with o.block(f"if {x} < menor"):
                o(f"menor = {x}")
        o.say("Mayor: ", E("mayor"), ", menor: ", E("menor"))
    elif v == 1:
        with o.defn(f"posicion_del_maximo({L})", "Índice del mayor elemento."):
            o("pos = 0")
            with o.block(f"for i in range(1, len({L}))"):
                with o.block(f"if {L}[i] > {L}[pos]"):
                    o("pos = i", "nuevo máximo")
            o("return pos")
        o(f"p = posicion_del_maximo({L})")
        o.say("El máximo es ", E(f"{L}[p]"), " y está en la posición ", E("p"))
    else:
        o.say("Mayor: ", E(f"max({L})"))
        o.say("Menor: ", E(f"min({L})"))
        o(f"rango = max({L}) - min({L})")
        o.say("Rango: ", E("rango"))


@family("Contar pares e impares", ["15"])
def pares(o: Out, r: random.Random):
    x = pick(r, "elem")
    if r.random() < 0.5:
        o.ask("limite", "Hasta qué número: ")
        src = "range(1, limite + 1)"
    else:
        L = pick(r, "lista")
        o(f"{L} = {ints(r, r.randint(5, 10))}")
        src = L
    o("pares = 0")
    o("impares = 0")
    with o.block(f"for {x} in {src}"):
        with o.block(f"if {x} % 2 == 0"):
            o.inc("pares")
        with o.block("else"):
            o.inc("impares")
    o.say("Pares: ", E("pares"))
    o.say("Impares: ", E("impares"))


@family("FizzBuzz")
def fizzbuzz(o: Out, r: random.Random):
    a, b = r.choice([(3, 5), (3, 5), (2, 7), (4, 6)])
    n = r.choice([15, 20, 30, 50, 100])
    v = r.randrange(3)
    if v == 0:
        with o.block(f"for i in range(1, {n + 1})"):
            with o.block(f"if i % {a} == 0 and i % {b} == 0"):
                o.say("FizzBuzz")
            with o.block(f"elif i % {a} == 0"):
                o.say("Fizz")
            with o.block(f"elif i % {b} == 0"):
                o.say("Buzz")
            with o.block("else"):
                o("print(i)")
    elif v == 1:
        with o.block(f"for i in range(1, {n + 1})"):
            o(f"s = {o.st.s('')}")
            with o.block(f"if i % {a} == 0"):
                o.inc("s", o.st.s("Fizz"))
            with o.block(f"if i % {b} == 0"):
                o.inc("s", o.st.s("Buzz"))
            with o.block("if s"):
                o("print(s)")
            with o.block("else"):
                o("print(i)")
    else:
        with o.defn("fizzbuzz(n)"):
            with o.block(f"if n % {a * b} == 0"):
                o(f"return {o.st.s('FizzBuzz')}")
            with o.block(f"if n % {a} == 0"):
                o(f"return {o.st.s('Fizz')}")
            with o.block(f"if n % {b} == 0"):
                o(f"return {o.st.s('Buzz')}")
            o("return str(n)")
        o("i = 1")
        with o.block(f"while i <= {n}"):
            o("print(fizzbuzz(i))")
            o.inc("i")


@family("Factorial", ["6"])
def factorial(o: Out, r: random.Random):
    v = r.randrange(3)
    if v == 2:
        with o.defn("factorial(n)", "Factorial de n, recursivo."):
            with o.block("if n <= 1"):
                o("return 1", "caso base")
            o("return n * factorial(n - 1)")
    else:
        with o.defn("factorial(n)"):
            o("resultado = 1")
            if v == 0:
                with o.block("for i in range(2, n + 1)"):
                    o.inc("resultado", "i", "*")
            else:
                with o.block("while n > 1"):
                    o.inc("resultado", "n", "*")
                    o.inc("n", "1", "-")
            o("return resultado")
    if r.random() < 0.5:
        o.ask("numero", "Ingresá un número: ")
        with o.block("if numero < 0"):
            o.say("No existe el factorial de un número negativo")
        with o.block("else"):
            o.say("", E("numero"), "! = ", E("factorial(numero)"))
    else:
        with o.block(f"for k in range({r.randint(5, 12)})"):
            o.say("", E("k"), "! = ", E("factorial(k)"))


@family("Fibonacci", ["10"])
def fibonacci(o: Out, r: random.Random):
    v = r.randrange(3)
    if v == 0:
        o("a, b = 0, 1")
        lim = r.choice([50, 100, 1000])
        with o.block(f"while a < {lim}"):
            o("print(a, end=' ')" if o.st.q == '"' and r.random() < 0.3 else 'print(a, end=" ")')
            o("a, b = b, a + b")
        o("print()")
    elif v == 1:
        o.ask("n", "¿Cuántos términos? ")
        o("serie = [0, 1]")
        with o.block("for i in range(2, n)"):
            o("serie.append(serie[i - 1] + serie[i - 2])")
        o("print(serie[:n])")
    else:
        with o.defn("fib(n)"):
            with o.block("if n < 2"):
                o("return n")
            o("return fib(n - 1) + fib(n - 2)")
        with o.block(f"for i in range({r.randint(8, 15)})"):
            o.say("fib(", E("i"), ") = ", E("fib(i)"))


@family("Números primos", ["30"])
def primos(o: Out, r: random.Random):
    with o.defn("es_primo(n)", "True si n es primo."):
        with o.block("if n < 2"):
            o("return False")
        if r.random() < 0.5:
            with o.block("for d in range(2, int(n ** 0.5) + 1)"):
                with o.block("if n % d == 0"):
                    o("return False")
        else:
            o("d = 2")
            with o.block("while d * d <= n"):
                with o.block("if n % d == 0"):
                    o("return False")
                o.inc("d")
        o("return True")
    if r.random() < 0.5:
        o.ask("limite", "Primos hasta: ")
        o("encontrados = []")
        with o.block("for n in range(2, limite + 1)"):
            with o.block("if es_primo(n)"):
                o("encontrados.append(n)")
        o("print(encontrados)")
        o.say("Hay ", E("len(encontrados)"), " primos")
    else:
        o(f"cuantos = {r.randint(5, 15)}")
        o("n = 2")
        o("hallados = 0")
        with o.block("while hallados < cuantos"):
            with o.block("if es_primo(n)"):
                o.say("", E("n"), end=" ")
                o.inc("hallados")
            o.inc("n")
        o("print()")


@family("Máximo común divisor", ["48", "36"])
def mcd(o: Out, r: random.Random):
    v = r.randrange(3)
    if v == 0:
        with o.defn("mcd(a, b)", "Algoritmo de Euclides."):
            with o.block("while b != 0"):
                o("a, b = b, a % b")
            o("return a")
    elif v == 1:
        with o.defn("mcd(a, b)"):
            with o.block("while b > 0"):
                o("resto = a % b")
                o("a = b")
                o("b = resto")
            o("return a")
    else:
        with o.defn("mcd(a, b)"):
            with o.block("if b == 0"):
                o("return a")
            o("return mcd(b, a % b)")
    if r.random() < 0.6:
        o.ask("x", "Primer número: ")
        o.ask("y", "Segundo número: ")
    else:
        o(f"x = {r.randint(10, 200)}")
        o(f"y = {r.randint(10, 200)}")
    o.say("MCD: ", E("mcd(x, y)"))
    if r.random() < 0.5:
        o.say("MCM: ", E("x * y // mcd(x, y)"))


@family("Palíndromos", ["Neuquén", "anita lava la tina", "hola"])
def palindromo(o: Out, r: random.Random):
    v = r.randrange(3)
    with o.defn("es_palindromo(texto)"):
        o(f"texto = texto.lower().replace({o.st.s(' ')}, {o.st.s('')})")
        if v == 0:
            o("return texto == texto[::-1]")
        elif v == 1:
            o("i = 0")
            o("j = len(texto) - 1")
            with o.block("while i < j"):
                with o.block("if texto[i] != texto[j]"):
                    o("return False")
                o.inc("i")
                o.inc("j", "1", "-")
            o("return True")
        else:
            o(f"al_reves = {o.st.s('')}")
            with o.block("for letra in texto"):
                o("al_reves = letra + al_reves")
            o("return al_reves == texto")
    if r.random() < 0.5:
        with o.block("for i in range(3)"):
            o.ask("palabra", "Palabra: ", None)
            with o.block("if es_palindromo(palabra)"):
                o.say("", E("palabra", False), " es palíndromo")
            with o.block("else"):
                o.say("", E("palabra", False), " no es palíndromo")
    else:
        words = r.sample(["oso", "reconocer", "Python", "radar", "neuquén", "sometemos", "casa"], 4)
        o(f"palabras = [{', '.join(o.st.s(w) for w in words)}]")
        with o.block("for p in palabras"):
            o("print(p, es_palindromo(p))")


@family("Contar vocales", ["Programar en Python es divertido"])
def vocales(o: Out, r: random.Random):
    T, c = pick(r, "texto"), pick(r, "letra")
    if r.random() < 0.5:
        o.ask(T, "Escribí una frase: ", None)
    else:
        o(f"{T} = {o.st.s(r.choice(['Murciélago', 'El veloz murciélago hindú', 'Había una vez un barco chiquito']))}")
    if r.random() < 0.6:
        o("cantidad = 0")
        with o.block(f"for {c} in {T}.lower()"):
            with o.block(f"if {c} in {o.st.s('aeiouáéíóú')}"):
                o.inc("cantidad")
        o.say("Vocales: ", E("cantidad"))
    else:
        o("conteo = {}")
        with o.block(f"for {c} in {T}.lower()"):
            with o.block(f"if {c} in {o.st.s('aeiou')}"):
                o(f"conteo[{c}] = conteo.get({c}, 0) + 1")
        with o.block("for vocal in sorted(conteo)"):
            o.say("", E("vocal", False), ": ", E("conteo[vocal]"))


@family("Invertir una cadena", ["hola mundo"])
def invertir(o: Out, r: random.Random):
    T = pick(r, "texto")
    o.ask(T, "Texto: ", None)
    v = r.randrange(3)
    if v == 0:
        o(f"invertida = {o.st.s('')}")
        with o.block(f"for i in range(len({T}) - 1, -1, -1)"):
            o.inc("invertida", f"{T}[i]")
    elif v == 1:
        o(f"invertida = {o.st.s('')}")
        with o.block(f"for letra in {T}"):
            o("invertida = letra + invertida")
    else:
        o(f"invertida = {T}[::-1]")
    o.say("Al revés: ", E("invertida", False))
    if r.random() < 0.4:
        o(f"palabras = {T}.split()")
        o("palabras.reverse()")
        o(f"print({o.st.s(' ')}.join(palabras))")


@family("Tabla de multiplicar", ["7"])
def tabla(o: Out, r: random.Random):
    if r.random() < 0.6:
        o.ask("n", "¿Qué tabla? ")
        with o.block("for i in range(1, 11)"):
            o.say("", E("n"), " x ", E("i"), " = ", E("n * i"))
    else:
        t = r.randint(5, 10)
        with o.block(f"for fila in range(1, {t + 1})"):
            with o.block(f"for col in range(1, {t + 1})"):
                o.say("", E("fila * col"), end="\t")
            o("print()")


@family("Adivinar el número", ["50", "25", "75", "12", "88", "60", "40", "33"])
def adivinar(o: Out, r: random.Random):
    o("import random")
    o.blank()
    hi = r.choice([10, 20, 50, 100])
    o(f"secreto = random.randint(1, {hi})")
    tries = r.randint(4, 7)
    if r.random() < 0.5:
        o("intentos = 0")
        o("acerto = False")
        with o.block(f"while intentos < {tries} and not acerto"):
            o.ask("n", "Adiviná: ")
            o.inc("intentos")
            with o.block("if n == secreto"):
                o("acerto = True")
            with o.block("elif n < secreto"):
                o.say("Más alto")
            with o.block("else"):
                o.say("Más bajo")
        with o.block("if acerto"):
            o.say("¡Ganaste en ", E("intentos"), " intentos!")
        with o.block("else"):
            o.say("Perdiste, era ", E("secreto"))
    else:
        with o.block(f"for intento in range({tries})"):
            o.ask("n", "Tu número: ")
            with o.block("if n == secreto"):
                o.say("¡Correcto!")
                o("break")
            o.say("Más grande" if r.random() < 0.5 else "No", "")
        o.say("Fin del juego")


@family("Menú de opciones", ["1", "5", "2", "x", "1", "3"])
def menu(o: Out, r: random.Random):
    state = r.choice(["saldo", "tareas"])
    o("saldo = 0" if state == "saldo" else "tareas = []")
    with o.block("while True"):
        o.say("1) " + ("Depositar" if state == "saldo" else "Agregar tarea"))
        o.say("2) " + ("Ver saldo" if state == "saldo" else "Ver tareas"))
        o.say("3) Salir")
        o.ask("opcion", "Opción: ", None)
        with o.block(f"if opcion == {o.st.s('1')}"):
            if state == "saldo":
                o.ask("monto", "Monto: ")
                o.inc("saldo", "monto")
            else:
                o(f"tareas.append({o.st.s('tarea')} + str(len(tareas) + 1))")
        with o.block(f"elif opcion == {o.st.s('2')}"):
            if state == "saldo":
                o.say("Saldo: ", E("saldo"))
            else:
                with o.block("for t in tareas"):
                    o.say("- ", E("t", False))
        with o.block(f"elif opcion == {o.st.s('3')}"):
            o("break")
        with o.block("else"):
            o.say("Opción inválida")
    o.say("¡Chau!")


@family("Calculadora", ["6", "*", "7"])
def calculadora(o: Out, r: random.Random):
    ops = [("sumar", "+"), ("restar", "-"), ("multiplicar", "*"), ("dividir", "/")]
    for name, sym in ops:
        with o.defn(f"{name}(a, b)"):
            if sym == "/" and r.random() < 0.6:
                with o.block("if b == 0"):
                    o.say("No se puede dividir por cero")
                    o("return None")
            o(f"return a {sym} b")
    o.ask("a", "Primer número: ", "float")
    o.ask("op", "Operación (+ - * /): ", None)
    o.ask("b", "Segundo número: ", "float")
    for k, (name, sym) in enumerate(ops):
        with o.block(f"{'if' if k == 0 else 'elif'} op == {o.st.s(sym)}"):
            o(f"resultado = {name}(a, b)")
    with o.block("else"):
        o("resultado = None")
        o.say("Operación desconocida")
    o.say("Resultado: ", E("resultado"))


@family("Notas y aprobados")
def notas(o: Out, r: random.Random):
    nota_min = r.choice([4, 6, 7])
    o(f"notas = [{', '.join(str(r.choice([r.randint(1, 10), round(r.uniform(1, 10), 1)])) for _ in range(r.randint(5, 9)))}]")
    v = r.randrange(3)
    if v == 0:
        o("aprobados = 0")
        with o.block("for nota in notas"):
            with o.block(f"if nota >= {nota_min}"):
                o.inc("aprobados")
        o.say("Aprobaron ", E("aprobados"), " de ", E("len(notas)"))
    elif v == 1:
        o("promedio = sum(notas) / len(notas)")
        o(f"estado = {o.st.s('aprobado')} if promedio >= {nota_min} else {o.st.s('desaprobado')}")
        o.say("Promedio ", E("round(promedio, 2)"), ": ", E("estado", False))
    else:
        names = r.sample(["Ana", "Luis", "Sofía", "Tomás", "Ñandú", "Zoe", "Iñaki", "Mía", "Joaquín"], 5)
        o(f"alumnos = [{', '.join(o.st.s(n) for n in names)}]")
        o("notas = notas[:5]")
        with o.block("for i in range(len(alumnos))"):
            with o.block(f"if notas[i] >= {nota_min}"):
                o.say("", E("alumnos[i]", False), ": aprobado con ", E("notas[i]"))
            with o.block("else"):
                o.say("", E("alumnos[i]", False), ": recupera")


@family("Conversión de temperaturas")
def temperaturas(o: Out, r: random.Random):
    with o.defn("celsius_a_fahrenheit(c)"):
        o("return c * 9 / 5 + 32")
    if r.random() < 0.5:
        with o.defn("fahrenheit_a_celsius(f)"):
            o("return (f - 32) * 5 / 9")
    lo, step = r.choice([(-10, 5), (0, 10), (-20, 10)])
    if r.random() < 0.5:
        with o.block(f"for c in range({lo}, 41, {step})"):
            o.say("", E("c"), "°C = ", E("round(celsius_a_fahrenheit(c), 1)"), "°F")
    else:
        o(f"medidas = [{', '.join(str(round(r.uniform(-5, 35), 1)) for _ in range(5))}]")
        o("convertidas = []")
        with o.block("for m in medidas"):
            o("convertidas.append(celsius_a_fahrenheit(m))")
        o("print(convertidas)")


@family("Ordenamiento")
def ordenar(o: Out, r: random.Random):
    L = pick(r, "lista")
    v = r.randrange(3)
    if v == 0:
        with o.defn(f"burbujeo({L})", "Ordena la lista en el lugar."):
            o(f"n = len({L})")
            with o.block("for i in range(n - 1)"):
                with o.block("for j in range(n - 1 - i)"):
                    with o.block(f"if {L}[j] > {L}[j + 1]"):
                        if r.random() < 0.6:
                            o(f"{L}[j], {L}[j + 1] = {L}[j + 1], {L}[j]")
                        else:
                            o(f"aux = {L}[j]")
                            o(f"{L}[j] = {L}[j + 1]")
                            o(f"{L}[j + 1] = aux")
        fn = "burbujeo"
    elif v == 1:
        with o.defn(f"seleccion({L})"):
            with o.block(f"for i in range(len({L}))"):
                o("minimo = i")
                with o.block(f"for j in range(i + 1, len({L}))"):
                    with o.block(f"if {L}[j] < {L}[minimo]"):
                        o("minimo = j")
                o(f"{L}[i], {L}[minimo] = {L}[minimo], {L}[i]")
        fn = "seleccion"
    else:
        with o.defn(f"insercion({L})"):
            with o.block(f"for i in range(1, len({L}))"):
                o(f"clave = {L}[i]")
                o("j = i - 1")
                with o.block(f"while j >= 0 and {L}[j] > clave"):
                    o(f"{L}[j + 1] = {L}[j]")
                    o.inc("j", "1", "-")
                o(f"{L}[j + 1] = clave")
        fn = "insercion"
    o(f"datos = {ints(r, r.randint(6, 12))}")
    o.say("Antes: ", E("datos"))
    o(f"{fn}(datos)")
    o.say("Después: ", E("datos"))


@family("Búsqueda en una lista", ["42"])
def busqueda(o: Out, r: random.Random):
    if r.random() < 0.5:
        with o.defn("buscar(lista, x)", "Posición de x, o -1 si no está."):
            with o.block("for i in range(len(lista))"):
                with o.block("if lista[i] == x"):
                    o("return i")
            o("return -1")
        o(f"lista = {ints(r, 10)}")
    else:
        with o.defn("buscar(lista, x)", "Búsqueda binaria en una lista ordenada."):
            o("izq = 0")
            o("der = len(lista) - 1")
            with o.block("while izq <= der"):
                o("medio = (izq + der) // 2")
                with o.block("if lista[medio] == x"):
                    o("return medio")
                with o.block("elif lista[medio] < x"):
                    o("izq = medio + 1")
                with o.block("else"):
                    o("der = medio - 1")
            o("return -1")
        o(f"lista = sorted({ints(r, 10)})")
    o.ask("buscado", "Número a buscar: ")
    o("pos = buscar(lista, buscado)")
    with o.block("if pos == -1"):
        o.say("No está")
    with o.block("else"):
        o.say("Está en la posición ", E("pos"))


@family("Matrices")
def matriz(o: Out, r: random.Random):
    f, c = r.randint(2, 4), r.randint(2, 4)
    rows = ["[" + ", ".join(str(r.randint(0, 9)) for _ in range(c)) + "]" for _ in range(f)]
    if r.random() < 0.5:
        o(f"matriz = [{', '.join(rows)}]")
    else:
        o("matriz = [")
        for row in rows:
            o(o.st.ind + row + ",")
        o("]")
    v = r.randrange(3)
    if v == 0:
        with o.block("for fila in matriz"):
            o("suma = 0")
            with o.block("for x in fila"):
                o.inc("suma", "x")
            o.say("Suma de la fila: ", E("suma"))
    elif v == 1:
        o("transpuesta = []")
        with o.block("for j in range(len(matriz[0]))"):
            o("columna = []")
            with o.block("for i in range(len(matriz))"):
                o("columna.append(matriz[i][j])")
            o("transpuesta.append(columna)")
        o("print(transpuesta)")
    else:
        with o.block("for i in range(len(matriz))"):
            with o.block("for j in range(len(matriz[i]))"):
                o.say("", E("matriz[i][j]"), end=" ")
            o("print()")


@family("Frecuencia de palabras")
def frecuencias(o: Out, r: random.Random):
    frase = r.choice(["el perro y el gato y el loro", "la casa la casa del árbol", "uno dos tres dos uno uno"])
    o(f"texto = {o.st.s(frase)}")
    o("frec = {}")
    with o.block("for p in texto.split()"):
        if r.random() < 0.5:
            with o.block("if p in frec"):
                o.inc("frec[p]")
            with o.block("else"):
                o("frec[p] = 1")
        else:
            o("frec[p] = frec.get(p, 0) + 1")
    if r.random() < 0.5:
        with o.block("for palabra, n in frec.items()"):
            o.say("", E("palabra", False), ": ", E("n"))
    else:
        o("mas_comun = None")
        with o.block("for palabra in frec"):
            with o.block("if mas_comun is None or frec[palabra] > frec[mas_comun]"):
                o("mas_comun = palabra")
        o.say("La más repetida es ", E("mas_comun", False))


@family("Agenda con diccionario", ["Ana", "Pedro", "Luis"])
def agenda(o: Out, r: random.Random):
    o("agenda = {")
    for n, t in [("Ana", "1234"), ("Luis", "5678"), ("Marta", "9012")][: r.randint(2, 3)]:
        o(f"{o.st.ind}{o.st.s(n)}: {o.st.s(t)},")
    o("}")
    with o.block("for i in range(3)"):
        o.ask("nombre", "Nombre: ", None)
        with o.block("if nombre in agenda"):
            o.say("Teléfono: ", E("agenda[nombre]", False))
        with o.block("else"):
            o.say("No está en la agenda")
            if r.random() < 0.5:
                o(f"agenda[nombre] = {o.st.s('sin teléfono')}")
    if r.random() < 0.5:
        o(f"del agenda[{o.st.s('Ana')}]")
    o.say("Contactos: ", E("len(agenda)"))


@family("Manejo de cadenas", ["maría de los ángeles"])
def cadenas(o: Out, r: random.Random):
    o.ask("nombre", "Tu nombre completo: ", None)
    o.say("En mayúsculas: ", E("nombre.upper()", False))
    if r.random() < 0.5:
        o.say("Con formato de título: ", E("nombre.title()", False))
    o.say("Letras: ", E(f"len(nombre.replace({o.st.s(' ')}, {o.st.s('')}))"))
    o(f"iniciales = {o.st.s('')}")
    with o.block("for parte in nombre.split()"):
        o.inc("iniciales", "parte[0].upper()")
    o.say("Iniciales: ", E("iniciales", False))


@family("Dígitos de un número", ["90417"])
def digitos(o: Out, r: random.Random):
    o.ask("n", "Número entero positivo: ")
    o("original = n")
    v = r.randrange(3)
    if v == 0:
        o("suma = 0")
        with o.block("while n > 0"):
            o.inc("suma", "n % 10")
            o.inc("n", "10", "//")
        o.say("La suma de los dígitos de ", E("original"), " es ", E("suma"))
    elif v == 1:
        o("cifras = 0")
        with o.block("while n > 0"):
            o("n = n // 10")
            o.inc("cifras")
        o.say("Tiene ", E("max(cifras, 1)"), " cifras")
    else:
        o("invertido = 0")
        with o.block("while n > 0"):
            o("invertido = invertido * 10 + n % 10")
            o("n //= 10")
        o.say("Al revés: ", E("invertido"))


@family("Años bisiestos", ["2024"])
def bisiesto(o: Out, r: random.Random):
    if r.random() < 0.5:
        with o.defn("es_bisiesto(anio)"):
            o("return anio % 4 == 0 and (anio % 100 != 0 or anio % 400 == 0)")
    else:
        with o.defn("es_bisiesto(año)"):
            with o.block("if año % 400 == 0"):
                o("return True")
            with o.block("if año % 100 == 0"):
                o("return False")
            o("return año % 4 == 0")
    if r.random() < 0.5:
        o.ask("a", "Año: ")
        with o.block("if es_bisiesto(a)"):
            o.say("", E("a"), " es bisiesto")
        with o.block("else"):
            o.say("", E("a"), " no es bisiesto")
    else:
        with o.block(f"for a in range({r.choice([1896, 1996, 2000])}, {r.choice([2030, 2040])}, 4)"):
            o("print(a, es_bisiesto(a))")


@family("Clasificar triángulos", ["3", "4", "5"])
def triangulo(o: Out, r: random.Random):
    for v in "abc":
        o.ask(v, f"Lado {v}: ", r.choice(["float", "int"]))
    with o.block("if a + b <= c or a + c <= b or b + c <= a"):
        o.say("No forman un triángulo")
    with o.block("elif a == b == c" if r.random() < 0.5 else "elif a == b and b == c"):
        o.say("Equilátero")
    with o.block("elif a == b or b == c or a == c"):
        o.say("Isósceles")
    with o.block("else"):
        o.say("Escaleno")
    if r.random() < 0.4:
        o("import math")
        o("s = (a + b + c) / 2")
        with o.block("if s > a and s > b and s > c"):
            o.say("Área: ", E("math.sqrt(s * (s - a) * (s - b) * (s - c))"))


@family("Patrones con asteriscos", ["5"])
def patrones(o: Out, r: random.Random):
    o.ask("n", "Altura: ")
    v = r.randrange(3)
    if v == 0:
        with o.block("for i in range(1, n + 1)"):
            o(f"print({o.st.s('*')} * i)")
    elif v == 1:
        with o.block("for i in range(1, n + 1)"):
            o(f"print({o.st.s(' ')} * (n - i) + {o.st.s('*')} * (2 * i - 1))")
    else:
        with o.block("for i in range(n)"):
            with o.block("for j in range(n)"):
                with o.block("if i == 0 or i == n - 1 or j == 0 or j == n - 1"):
                    o(f"print({o.st.s('#')}, end={o.st.s('')})")
                with o.block("else"):
                    o(f"print({o.st.s(' ')}, end={o.st.s('')})")
            o("print()")


@family("Interés compuesto y ahorro", ["10000", "5", "3"])
def ahorro(o: Out, r: random.Random):
    if r.random() < 0.5:
        o.ask("capital", "Capital inicial: ", "float")
        o.ask("tasa", "Tasa anual (%): ", "float")
        o.ask("anios", "Años: ")
        with o.block("for anio in range(1, anios + 1)"):
            o("capital = capital * (1 + tasa / 100)")
            o.say("Año ", E("anio"), ": $", E("round(capital, 2)"))
    else:
        o(f"meta = {r.choice([5000, 12000, 30000])}")
        o(f"ahorro_mensual = {r.choice([500, 750, 1200])}")
        o("saldo = 0")
        o("meses = 0")
        with o.block("while saldo < meta"):
            o.inc("saldo", "ahorro_mensual")
            o.inc("meses")
        o.say("Llegás a la meta en ", E("meses"), " meses")


@family("Validar la entrada", ["abc", "-3", "20"])
def validar(o: Out, r: random.Random):
    if r.random() < 0.5:
        with o.defn("leer_entero(mensaje)", "Pide un entero hasta que sea válido."):
            with o.block("while True"):
                with o.block("try"):
                    o("return int(input(mensaje))")
                with o.block("except ValueError"):
                    o.say("Eso no es un número entero")
        o(f"edad = leer_entero({o.st.s('Edad: ')})")
        with o.block("while edad < 0"):
            o.say("La edad no puede ser negativa")
            o(f"edad = leer_entero({o.st.s('Edad: ')})")
    else:
        with o.block("while True"):
            with o.block("try"):
                o.ask("edad", "Edad: ")
            with o.block("except ValueError"):
                o.say("Ingresá un número")
                o("continue")
            with o.block("if edad >= 0"):
                o("break")
            o.say("Tiene que ser positiva")
    o(f"categoria = {o.st.s('mayor')} if edad >= 18 else {o.st.s('menor')}")
    o.say("Sos ", E("categoria", False), " de edad")


@family("Dibujo con el lienzo")
def dibujo(o: Out, r: random.Random):
    o("import lienzo")
    o.blank()
    v = r.randrange(4)
    colors = ["red", "blue", "green", "orange", "purple"]
    if v == 0:
        with o.block(f"for i in range({r.randint(4, 10)})"):
            o(f"lienzo.circulo(40 + i * 35, 150, 15, {o.st.s(r.choice(colors))}, relleno=True)")
    elif v == 1:
        o("tam = 40")
        with o.block("for fila in range(5)"):
            with o.block("for col in range(8)"):
                with o.block("if (fila + col) % 2 == 0"):
                    o(f"lienzo.rect(col * tam, fila * tam, tam, tam, {o.st.s('black')}, True)")
    elif v == 2:
        o("x = 20")
        with o.block("while x < lienzo.ANCHO"):
            o(f"lienzo.linea(x, 0, x, lienzo.ALTO, {o.st.s(r.choice(colors))})")
            o.inc("x", str(r.choice([20, 40, 50])))
        o(f"lienzo.texto(10, 20, {o.st.s('Rayas')})")
    else:
        with o.block(f"for paso in range({r.randint(5, 20)})"):
            o("lienzo.limpiar()")
            o(f"lienzo.circulo(20 + paso * 10, 150, 20, {o.st.s('red')}, relleno=True)")
            o("lienzo.esperar(0.05)")


@family("Potencias", ["2", "10"])
def potencia(o: Out, r: random.Random):
    if r.random() < 0.6:
        with o.defn("potencia(base, exponente)"):
            o("resultado = 1")
            with o.block("for _ in range(exponente)" if r.random() < 0.5 else "for i in range(exponente)"):
                o.inc("resultado", "base", "*")
            o("return resultado")
    else:
        with o.defn("potencia(base, exponente)"):
            with o.block("if exponente == 0"):
                o("return 1")
            o("return base * potencia(base, exponente - 1)")
    o.ask("b", "Base: ")
    o.ask("e", "Exponente: ")
    o.say("", E("b"), "^", E("e"), " = ", E("potencia(b, e)"))
    o("print(potencia(b, e) == b ** e)")


@family("Números binarios", ["37"])
def binario(o: Out, r: random.Random):
    o.ask("n", "Número decimal: ")
    o(f"binario = {o.st.s('')}")
    with o.block("if n == 0"):
        o(f"binario = {o.st.s('0')}")
    with o.block("while n > 0"):
        o("binario = str(n % 2) + binario")
        o.inc("n", "2", "//")
    o.say("En binario: ", E("binario", False))
    if r.random() < 0.5:
        o("decimal = 0")
        with o.block("for bit in binario"):
            o("decimal = decimal * 2 + int(bit)")
        o.say("De vuelta: ", E("decimal"))


@family("Listas paralelas")
def paralelas(o: Out, r: random.Random):
    names = r.sample(["Ana", "Bruno", "Carla", "Dante", "Elena", "Facu", "Gimena"], 5)
    o(f"nombres = [{', '.join(o.st.s(n) for n in names)}]")
    o(f"edades = {ints(r, 5, 10, 40)}")
    v = r.randrange(3)
    if v == 0:
        with o.block("for i in range(len(nombres))"):
            with o.block("if edades[i] >= 18"):
                o.say("", E("nombres[i]", False), " es mayor de edad")
    elif v == 1:
        with o.block("for nombre, edad in zip(nombres, edades)"):
            o.say("", E("nombre", False), " tiene ", E("edad"), " años")
    else:
        o("mayores = []")
        with o.block("for i, edad in enumerate(edades)"):
            with o.block("if edad >= 18"):
                o("mayores.append(nombres[i])")
        o("print(mayores)")


@family("Tuplas y desempaquetado")
def tuplas(o: Out, r: random.Random):
    o("import math")
    o.blank(o.st.gap)
    with o.defn("min_max(lista)"):
        o("return min(lista), max(lista)")
    with o.defn("distancia(p, q)"):
        o("x1, y1 = p")
        o("x2, y2 = q")
        o("return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)")
    o(f"a = ({r.randint(0, 9)}, {r.randint(0, 9)})")
    o(f"b = ({r.randint(0, 9)}, {r.randint(0, 9)})")
    o.say("Distancia: ", E("round(distancia(a, b), 3)"))
    o(f"menor, mayor = min_max({ints(r, 6)})")
    o("print(menor, mayor)")
    if r.random() < 0.5:
        o("menor, mayor = mayor, menor", "intercambio")
        o("print(menor, mayor)")


@family("Simulación con dados")
def dados(o: Out, r: random.Random):
    o("import random")
    o.blank()
    o(f"tiradas = {r.choice([100, 600, 1000])}")
    o("caras = [0] * 6")
    with o.block("for _ in range(tiradas)"):
        o("cara = random.randint(1, 6)")
        o.inc("caras[cara - 1]")
    with o.block("for i in range(6)"):
        if r.random() < 0.5:
            o.say("", E("i + 1"), ": ", E(f"{o.st.s('#')} * (caras[i] * 50 // tiradas)", False))
        else:
            o.say("Cara ", E("i + 1"), ": ", E("caras[i]"), " veces")


@family("Movimientos de una cuenta")
def cuenta(o: Out, r: random.Random):
    o(f"saldo = {r.choice([0, 100, 1000])}")
    movs = [(r.choice(["deposito", "extraccion"]), r.choice([50, 200, 500, 1500])) for _ in range(r.randint(3, 6))]
    o("movimientos = [" + ", ".join(f"({o.st.s(t)}, {m})" for t, m in movs) + "]")
    with o.block("for tipo, monto in movimientos"):
        with o.block(f"if tipo == {o.st.s('deposito')}"):
            o.inc("saldo", "monto")
        with o.block("elif monto > saldo"):
            o.say("Fondos insuficientes para extraer ", E("monto"))
        with o.block("else"):
            o.inc("saldo", "monto", "-")
    o.say("Saldo final: ", E("saldo"))


@family("Mezcla con construcciones fuera del subconjunto")
def avanzado(o: Out, r: random.Random):
    snippets = r.sample(OPAQUE, 3)
    for s in snippets:
        for line in s.splitlines():
            o(line)
        o.blank()
    o(f"numeros = {ints(r, 6)}")
    o("total = 0")
    with o.block("for n in numeros"):
        o.inc("total", "n")
    o("print(total)")


#: Fragmentos fuera del subconjunto de bloques: quedan opacos (SPEC §2.4).
OPAQUE = [
    "cuadrados = [x ** 2 for x in range(10)]\nprint(cuadrados)",
    "pares = [x for x in range(20) if x % 2 == 0]",
    "edades = {'ana': 30, 'luis': 25}\nordenados = sorted(edades, key=lambda k: edades[k])\nprint(ordenados)",
    "class Punto:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n\n    def __repr__(self):\n        return f'Punto({self.x}, {self.y})'\n\n\nprint(Punto(1, 2))",
    "contador = 0\n\n\ndef incrementar():\n    global contador\n    contador += 1\n\n\nincrementar()",
    "inversa = {v: k for k, v in {'a': 1, 'b': 2}.items()}",
    "assert 2 + 2 == 4, 'la aritmética falló'",
    "def promedio(*valores):\n    return sum(valores) / len(valores)\n\n\nprint(promedio(1, 2, 3))",
    "doble = lambda n: n * 2\nprint(doble(21))",
    "primero, *resto = [1, 2, 3, 4]\nprint(primero, resto)",
    "if (n := len('hola')) > 3:\n    print(n)",
    "nombres = ['b', 'a']\nnombres.sort()\nprint(', '.join(nombres))",
    "import math as m\nfrom random import choice\nprint(m.floor(2.5), choice([1]))",
    "tabla = [[i * j for j in range(1, 4)] for i in range(1, 4)]",
    "texto = '''varias\nlíneas'''\nprint(texto)",
    "for i, letra in enumerate('abc', start=1):\n    print(i, letra)\nelse:\n    print('fin')",
]


# ------------------------------------------------------------------ armado

HEADERS = [
    lambda t, k: [f"# Ejercicio {k}: {t}"],
    lambda t, k: [f"# {t}"],
    lambda t, k: [f'"""{t}."""'],
    lambda t, k: [f"# Práctica {k % 9 + 1} - {t.lower()}", "# Programación I"],
    lambda t, k: [],
]

DRAFTS = [
    ["# [borrador] print(total)"],
    ["# [borrador] x = 0", "# [borrador] for i in range(3):", "# [borrador]     print(i)"],
    ["# [borrador] ___ + 1"],
    ["# [borrador] input()"],
]


def program(k: int, salt: int = 0) -> tuple[str, str, list[str] | None]:
    r = random.Random((SEED * 1000 + k) * 7 + salt)
    name, title, fn, inputs = FAMILIES[k % len(FAMILIES)]
    st = Style(r)
    o = Out(st)
    head = r.choices(HEADERS, [25, 25, 15, 10, 25])[0](title, k)
    o.lines.extend(head)
    if head and r.random() < 0.8:
        o.blank()
    body = Out(st)
    fn(body, r)
    lines = body.lines
    # Imports al principio (como los escribiría la mayoría).
    imports = [l for l in lines if l.startswith("import ")]
    if imports and r.random() < 0.7:
        lines = [l for l in lines if not l.startswith("import ")]
        while lines and not lines[0]:
            lines.pop(0)
        o.lines.extend(imports)
        o.blank(st.gap if any(l.startswith("def ") for l in lines) else 1)
    if st.main:
        lines = wrap_main(lines, st, r)
    o.lines.extend(lines)
    if r.random() < 0.08:
        o.lines.extend(["", *r.choice(OPAQUE).splitlines()])
    if r.random() < 0.07:
        d = r.choice(DRAFTS)
        at = r.randrange(len(o.lines) + 1)
        # Solo entre sentencias de nivel de módulo.
        while at < len(o.lines) and o.lines[at][:1] in (" ", "\t"):
            at += 1
        o.lines[at:at] = d
    return f"s{k:03d}_{name}.py", o.text(), inputs


def wrap_main(lines: list[str], st: Style, r: random.Random) -> list[str]:
    """Pasa el código suelto del módulo a `def main()` con la guarda __main__."""
    defs, loose, i = [], [], 0
    while i < len(lines):
        line = lines[i]
        if line.startswith(("def ", "import ", "from ")) or (line.startswith(("#", '"""')) and not loose):
            j = i + 1
            while j < len(lines) and (not lines[j] or lines[j][:1] in (" ", "\t")):
                j += 1
            defs.extend(lines[i:j])
            i = j
        else:
            loose.append(line)
            i += 1
    while defs and not defs[-1]:
        defs.pop()
    body = [st.ind + l if l else "" for l in loose]
    while body and not body[-1]:
        body.pop()
    gap = [""] * st.gap
    q = st.q
    out = defs + (gap if defs else []) + ["def main():", *body, *gap, f"if __name__ == {q}__main__{q}:", st.ind + "main()"]
    return out


def generate() -> dict[str, tuple[str, list[str] | None]]:
    out = {}
    seen = set()
    for k in range(COUNT):
        salt = 0
        name, text, inputs = program(k)
        while text in seen:  # sin programas repetidos
            salt += 1
            name, text, inputs = program(k, salt)
        seen.add(text)
        out[name] = (text, inputs)
    return out


# ------------------------------------------------------------------ verificación

STUB = '''
import random, sys, types
random.seed(0)
lz = types.ModuleType("lienzo")
lz.ANCHO, lz.ALTO = 400, 300
for f in ("linea", "rect", "circulo", "texto", "limpiar", "esperar"):
    setattr(lz, f, lambda *a, **k: None)
sys.modules["lienzo"] = lz
path = sys.argv[1]
code = compile(open(path, encoding="utf-8").read(), path, "exec")
try:
    exec(code, {"__name__": "__main__"})
except EOFError:
    pass  # pidió más entrada de la prevista: no es un error del programa
'''

DEFAULT_INPUT = ["5", "3", "8", "2", "0", "-1", "4", "1", "6", "0"]


def run_one(path: Path, inputs: list[str] | None, stub: str) -> str | None:
    stdin = "\n".join(inputs if inputs is not None else DEFAULT_INPUT) + "\n"
    try:
        p = subprocess.run([sys.executable, "-I", stub, str(path)], input=stdin, capture_output=True, text=True, timeout=20)
    except subprocess.TimeoutExpired:
        return f"{path.name}: no terminó en 20 s"
    if p.returncode != 0:
        return f"{path.name}:\n{p.stderr.strip()}"
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="verificar que los archivos commiteados coinciden con el generador")
    ap.add_argument("--run", action="store_true", help="ejecutar cada programa en CPython con entrada precargada")
    a = ap.parse_args()
    progs = generate()
    errors = []
    for name, (text, _) in progs.items():
        try:
            compile(text, name, "exec")
        except SyntaxError as e:
            errors.append(f"{name}: {e}")
    if a.check:
        on_disk = {p.name: p.read_text(encoding="utf-8") for p in OUT.glob("*.py")}
        if on_disk.keys() != progs.keys():
            errors.append("los archivos de test/corpus/sintetico/ no coinciden con el generador")
        errors += [f"{n}: difiere del generador" for n, (t, _) in progs.items() if on_disk.get(n, t) != t]
    else:
        OUT.mkdir(parents=True, exist_ok=True)
        for p in OUT.glob("*.py"):
            if p.name not in progs:
                p.unlink()
        for name, (text, _) in progs.items():
            (OUT / name).write_text(text, encoding="utf-8")
    if a.run and not errors:
        with tempfile.TemporaryDirectory() as tmp:
            stub = os.path.join(tmp, "correr.py")
            Path(stub).write_text(STUB, encoding="utf-8")
            srcdir = Path(tmp) / "p"
            srcdir.mkdir()
            for name, (text, _) in progs.items():
                (srcdir / name).write_text(text, encoding="utf-8")
            with concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as ex:
                futs = [ex.submit(run_one, srcdir / n, inp, stub) for n, (_, inp) in progs.items()]
                errors += [e for f in futs if (e := f.result())]
    families = len({n.split("_", 1)[1] for n in progs})
    if errors:
        print("\n\n".join(errors), file=sys.stderr)
        sys.exit(1)
    print(f"{len(progs)} programas de {families} familias" + (" (ejecutados sin errores)" if a.run else ""))


if __name__ == "__main__":
    main()
