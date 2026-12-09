import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function GetStarted() {
  return (
    <main className="container mx-auto max-w-4xl px-4 py-10 sm:py-16">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="font-serif text-3xl font-bold tracking-tight sm:text-4xl">Get started</h1>
        <p className="mt-4 text-muted-foreground">
          Choose the support you need. If you already have an account, sign in instead.
        </p>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Support after a loss</CardTitle>
            <CardDescription>Create a family account to help manage the steps that follow a loss.</CardDescription>
          </CardHeader>
          <CardContent className="mt-auto">
            <Button asChild className="min-h-11 w-full">
              <Link href="/register">Create a family account</Link>
            </Button>
          </CardContent>
        </Card>
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Plan ahead with HeartPlan</CardTitle>
            <CardDescription>Create a HeartPlan to record your wishes and prepare for the future.</CardDescription>
          </CardHeader>
          <CardContent className="mt-auto">
            <Button asChild className="min-h-11 w-full">
              <Link href="/heartplan-register">Create a HeartPlan</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">Sign in</Link>
      </p>
    </main>
  );
}
