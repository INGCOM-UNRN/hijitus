class Animal:
    """Un animal con nombre."""

    def __init__(self, nombre):
        self.nombre = nombre

    def hablar(self):
        return "..."

    def presentarse(self):
        return f"{self.nombre} dice {self.hablar()}"


class Perro(Animal):
    def __init__(self, nombre, raza):
        super().__init__(nombre)
        self.raza = raza

    def hablar(self):
        return "guau"


class Gato(Animal):  # sin __init__ propio
    def hablar(self):
        return "miau"


animales = [Perro("Toby", "caniche"), Gato("Michi"), Animal("Pepe")]
for a in animales:
    print(a.presentarse())
total = 0
for a in animales:
    if isinstance(a, Perro):
        total = total + 1
print("perros:", total, animales[0].raza)
